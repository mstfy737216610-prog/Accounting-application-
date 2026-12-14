import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../data/seedData';
import { matchUserCredentials } from './backupSyncEngine';
import {
  buildSupabaseUpsertRow,
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  derivePhoneAuthEmail,
  enqueueOutboxEntry,
  mergeCloudSyncOutcomeIntoLatestState,
  registerOwnerAccountInState,
  repairSyncRange,
  runCloudSyncAll,
  runWithSyncLock,
  SYNCABLE_TABLE_NAMES,
  verifyBranchJoinKeyRemote,
} from './cloudSyncService';
import {
  isValidBranchJoinKeyFormat,
  isValidOneTimeTokenFormat,
  normalizeBranchJoinKey,
} from './licenseEngine';
import { captureClockAnchor, getTrustedEpochMs } from './monotonicClock';
import { encodeSqliteGzipDb, decodeSqliteGzipDb, isGzipBuffer } from './sqliteBinary';

// Provide minimal in-memory localStorage mock for Node test runner
function installMemoryStorage() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
  };
}

test('monotonicClock never regresses even when device system wall clock is rolled backward', () => {
  installMemoryStorage();
  const baseMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  captureClockAnchor(baseMs);

  const forward = getTrustedEpochMs({
    nowSystemMs: baseMs - 86_400_000, // User turned system clock back 1 day!
    elapsedNowMs: 5000,
    source: 'web_performance_now',
  });
  assert.ok(forward >= baseMs, `Expected monotonic timestamp >= ${baseMs}, got ${forward}`);

  const second = getTrustedEpochMs({
    nowSystemMs: baseMs - 172_800_000, // Back 2 days!
    elapsedNowMs: 12000,
    source: 'web_performance_now',
  });
  assert.ok(second >= forward, `Expected second reading (${second}) >= first (${forward})`);
});

test('registerOwnerAccountInState creates owner, main branch, roles and sync_outbox entries; rejects duplicate phone', () => {
  const seed = createSeedState();
  const res = registerOwnerAccountInState({
    state: seed,
    fullName: 'أحمد يحيى المالك',
    countryCode: '+967',
    phone: '771122334',
    email: 'owner.new@alkahlani.test',
    password: 'StrongPassword123',
    storeName: 'متجر المالك النموذجي',
  });

  assert.equal(res.ok, true);
  assert.ok(res.ownerUser);
  assert.ok(res.mainBranch);
  assert.ok(res.nextState);
  assert.equal(res.mainBranch.isMain, true);
  assert.ok(res.ownerUser.userId);
  assert.equal(res.nextState.settings.syncConfig?.cloudUserId, res.ownerUser.userId);
  assert.ok((res.nextState.syncOutbox?.length || 0) >= 3);

  const dup = registerOwnerAccountInState({
    state: res.nextState,
    fullName: 'مكرر',
    countryCode: '+967',
    phone: '771122334',
    email: 'other@alkahlani.test',
    password: 'StrongPassword123',
  });
  assert.equal(dup.ok, false);
});

test('matchUserCredentials authenticates via employeeNumber and blocks inactive employees (is_active != 1)', () => {
  const seed = createSeedState();
  seed.users.push({
    id: 'usr-emp-test',
    username: 'cashier_emp',
    password: 'emp-pass-1',
    fullName: 'موظف كاشير تجريبي',
    employeeNumber: 'EMP-909',
    countryCode: '+967',
    phone: '779900112',
    email: 'cashier909@alkahlani.test',
    role: 'junior',
    branchId: seed.branches[0].id,
    isActive: true,
    createdAt: '2026-12-01T00:00:00Z',
  });
  seed.users.push({
    id: 'usr-emp-inactive',
    username: 'cashier_disabled',
    password: 'emp-pass-2',
    fullName: 'موظف موقوف',
    employeeNumber: 'EMP-910',
    phone: '779900113',
    role: 'junior',
    branchId: seed.branches[0].id,
    isActive: false,
    createdAt: '2026-12-01T00:00:00Z',
  });

  const okEmp = matchUserCredentials({
    users: seed.users,
    branches: seed.branches,
    username: 'EMP-909',
    password: 'emp-pass-1',
  });
  assert.equal(okEmp.ok, true);
  assert.equal(okEmp.ok && okEmp.user.id, 'usr-emp-test');

  const blocked = matchUserCredentials({
    users: seed.users,
    branches: seed.branches,
    username: 'EMP-910',
    password: 'emp-pass-2',
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.reason, 'inactive');
  }
});

test('runCloudSyncAll handles offline queueing, mutex concurrency lock, Push, Delete and Pull differential watermarks', async () => {
  installMemoryStorage();
  const seed = createSeedState();
  const branch = seed.branches[0];
  const cust = {
    ...seed.customers[0],
    globalId: 'gid-cust-sync-1',
    syncFlag: 0 as const,
  };
  let outbox = enqueueOutboxEntry([], {
    tableName: 'customers',
    operation: 'INSERT',
    recordId: cust.id,
    globalId: cust.globalId,
    payload: cust,
    userId: 'owner-uid-1',
    branchId: branch.id,
    nowIso: '2026-12-10T10:00:00.000Z',
  });
  outbox = enqueueOutboxEntry(outbox, {
    tableName: 'customers',
    operation: 'DELETE',
    recordId: 'cust-del-1',
    globalId: 'gid-cust-del-1',
    payload: { id: 'cust-del-1' },
    userId: 'owner-uid-1',
    branchId: branch.id,
    nowIso: '2026-12-10T10:01:00.000Z',
  });

  const queuedState = {
    ...seed,
    customers: [cust],
    syncOutbox: outbox,
    settings: {
      ...seed.settings,
      syncConfig: {
        orgId: 'ORG-TEST',
        orgSyncEmail: 'sync@test.com',
        deviceRole: 'hq_admin' as const,
        lateEditMergePolicy: 'freeze_for_review' as const,
        cloudUserId: 'owner-uid-1',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'demo-anon-key',
      },
    },
  };

  // Offline run keeps entries safely queued
  const offlineRes = await runCloudSyncAll({ state: queuedState, isOnline: false });
  assert.equal(offlineRes.mode, 'offline_queued');
  assert.equal(offlineRes.remainingOutboxCount, 2);

  // Mutex test: concurrent run returns locked_busy
  let busyResMode = '';
  await runWithSyncLock(async () => {
    const concurrent = await runCloudSyncAll({ state: queuedState, isOnline: true });
    busyResMode = concurrent.mode;
  });
  assert.equal(busyResMode, 'locked_busy');

  // Online differential Push + Delete + Pull via mock fetch
  const requests: Array<{ method: string; url: string }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    requests.push({ method, url });
    if (method === 'GET' && url.includes('/rest/v1/customers')) {
      return new Response(
        JSON.stringify([
          {
            global_id: 'gid-cust-remote-2',
            sync_flag: 1,
            updated_at: '2026-12-10T11:00:00.000Z',
            payload_json: {
              id: 'cust-remote-2',
              globalId: 'gid-cust-remote-2',
              code: 'CUS-R2',
              branchId: branch.id,
              name: 'عميل مسحوب سحابياً',
              phone: '770000222',
              regionId: seed.regions[0]?.id || '',
              groupId: seed.customerGroups[0]?.id || '',
              openingBalance: 0,
              balance: 5000,
              lastPaymentDate: null,
              createdAt: '2026-12-10T11:00:00.000Z',
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (method === 'GET') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const syncedRes = await runCloudSyncAll({
    state: queuedState,
    isOnline: true,
    fetchImpl: mockFetch,
    nowMs: Date.UTC(2026, 11, 10, 12, 0, 0),
  });

  assert.equal(syncedRes.mode, 'synced');
  assert.equal(syncedRes.pushedCount, 1);
  assert.equal(syncedRes.deletedCount, 1);
  assert.equal(syncedRes.pulledCount, 1);
  assert.equal(syncedRes.remainingOutboxCount, 0);
  assert.ok(syncedRes.nextState.customers.some((c) => c.id === 'cust-remote-2'));
  assert.equal(
    syncedRes.nextState.customers.find((c) => c.id === cust.id)?.syncFlag,
    1
  );
  assert.ok(requests.some((r) => r.method === 'DELETE' && r.url.includes('gid-cust-del-1')));
});

test('repairSyncRange supports Push re-queueing (syncFlag=0) and Pull watermark rewind', () => {
  installMemoryStorage();
  const seed = createSeedState();
  const syncedState = {
    ...seed,
    branches: seed.branches.map((b) => ({
      ...b,
      globalId: `gid-${b.id}`,
      syncFlag: 1 as const,
      updatedAt: '2026-12-08T10:00:00.000Z',
    })),
    settings: {
      ...seed.settings,
      syncConfig: {
        orgId: 'ORG-1',
        orgSyncEmail: 'a@b.com',
        deviceRole: 'hq_admin' as const,
        lateEditMergePolicy: 'freeze_for_review' as const,
        lastOnlinePullAt: Date.UTC(2026, 11, 10),
        tableSyncWatermarks: { branches: Date.UTC(2026, 11, 10) },
      },
    },
  };

  const pushRepair = repairSyncRange({
    state: syncedState,
    tableName: 'branches',
    fromDateIso: '2026-12-01',
    toDateIso: '2026-12-10',
    mode: 'push',
  });
  assert.equal(pushRepair.ok, true);
  assert.equal(pushRepair.affectedCount, syncedState.branches.length);
  assert.ok(pushRepair.nextState.branches.every((b) => b.syncFlag === 0));
  assert.equal(pushRepair.nextState.syncOutbox?.length, syncedState.branches.length);

  const pullRepair = repairSyncRange({
    state: syncedState,
    tableName: 'branches',
    fromDateIso: '2026-12-05',
    toDateIso: '2026-12-10',
    mode: 'pull',
  });
  assert.equal(pullRepair.ok, true);
  assert.ok(
    (pullRepair.nextState.settings.syncConfig?.tableSyncWatermarks?.branches ?? Infinity) <
      Date.UTC(2026, 11, 5, 1)
  );
});

test('encodeSqliteGzipDb and decodeSqliteGzipDb roundtrip compressed .db.gz with SHA-256 integrity', async () => {
  const seed = createSeedState();
  const gz = await encodeSqliteGzipDb(seed);
  assert.ok(isGzipBuffer(gz.bytes), 'Expected gzip magic header 0x1F 0x8B');
  assert.ok(gz.bytes.byteLength < gz.uncompressedBytes, 'Expected gzip compression savings');

  const decoded = await decodeSqliteGzipDb(gz.bytes);
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.equal(decoded.metadata.checksumSha256, gz.metadata.checksumSha256);
    assert.equal(decoded.state.branches.length, seed.branches.length);
    assert.equal(decoded.metadata.compressed, true);
  }
});

test('runCloudSyncAll pulls all 18 syncable tables including warehouses/cashboxes/users/returns/expenses/product_ledger/daily_shift_closings and preserves local password', async () => {
  installMemoryStorage();
  const seed = createSeedState();
  const existingAdmin = seed.users[0];
  const stateWithRemoteTarget = {
    ...seed,
    users: [
      {
        ...existingAdmin,
        globalId: 'gid-admin-local',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    settings: {
      ...seed.settings,
      syncConfig: {
        orgId: 'ORG-16',
        orgSyncEmail: 'sync16@test.com',
        deviceRole: 'hq_admin' as const,
        lateEditMergePolicy: 'freeze_for_review' as const,
        cloudUserId: 'owner-uid-16',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'demo-anon-key',
      },
    },
  };

  const pulledTables = new Set<string>();
  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = url.match(/\/rest\/v1\/([a-z_]+)\?/);
    const table = match?.[1] || '';
    pulledTables.add(table);

    if (table === 'users') {
      return new Response(
        JSON.stringify([
          {
            global_id: 'gid-admin-local',
            sync_flag: 1,
            updated_at: '2026-12-12T10:00:00.000Z',
            payload_json: {
              id: existingAdmin.id,
              globalId: 'gid-admin-local',
              username: existingAdmin.username,
              fullName: 'اسم محدّث من السحابة',
              role: existingAdmin.role,
              branchId: existingAdmin.branchId,
              phone: existingAdmin.phone,
              isActive: true,
              createdAt: existingAdmin.createdAt,
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (table === 'daily_shift_closings') {
      return new Response(
        JSON.stringify([
          {
            global_id: 'gid-shift-remote-1',
            sync_flag: 1,
            updated_at: '2026-12-12T10:00:00.000Z',
            payload_json: {
              id: 'shift-remote-1',
              globalId: 'gid-shift-remote-1',
              shiftNumber: 'SH-REMOTE-01',
              branchId: seed.branches[0].id,
              cashboxId: seed.cashboxes[0]?.id || 'cb-1',
              date: '2026-12-12',
              openingCash: 1000,
              expectedCash: 2500,
              actualCash: 2500,
              variance: 0,
              status: 'closed',
              closedByUserId: existingAdmin.id,
              closedByName: existingAdmin.fullName,
              createdAt: '2026-12-12T10:00:00.000Z',
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const res = await runCloudSyncAll({
    state: stateWithRemoteTarget,
    isOnline: true,
    fetchImpl: mockFetch,
    nowMs: Date.UTC(2026, 11, 12, 12, 0, 0),
  });

  assert.equal(res.mode, 'synced');
  assert.equal(res.pulledCount, 2);
  assert.equal(pulledTables.size, SYNCABLE_TABLE_NAMES.length);
  const updatedAdmin = res.nextState.users.find((u) => u.id === existingAdmin.id);
  assert.equal(updatedAdmin?.fullName, 'اسم محدّث من السحابة');
  assert.equal(updatedAdmin?.password, existingAdmin.password);
  assert.ok((res.nextState.dailyShiftClosings || []).some((s) => s.id === 'shift-remote-1'));

  const repairReturnsOnly = repairSyncRange({
    state: {
      ...seed,
      invoices: [
        { ...seed.invoices[0], id: 'inv-sale-1', type: 'sale', updatedAt: '2026-12-10T09:00:00.000Z', syncFlag: 1 },
        { ...seed.invoices[0], id: 'inv-ret-1', type: 'sale_return', updatedAt: '2026-12-10T09:00:00.000Z', syncFlag: 1 },
      ],
    },
    tableName: 'returns',
    fromDateIso: '2026-12-01',
    toDateIso: '2026-12-12',
    mode: 'push',
  });
  assert.equal(repairReturnsOnly.affectedCount, 1);
});

test('decodeSqliteBinaryDb imports Android APK erp_state databases and rejects tampered checksums', async () => {
  const initSqlJs = (await import('sql.js/dist/sql-wasm-inline.js')).default;
  const { computeStateChecksum } = await import('./databaseEngine');
  const { decodeSqliteBinaryDb } = await import('./sqliteBinary');
  const SQL = await initSqlJs();
  const seed = createSeedState();
  const stateJson = JSON.stringify(seed);
  const checksum = computeStateChecksum(stateJson);

  const db = new SQL.Database();
  db.run('CREATE TABLE erp_state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL, checksum TEXT NOT NULL, updated_at INTEGER NOT NULL);');
  db.run('INSERT INTO erp_state (id, payload, checksum, updated_at) VALUES (1, ?, ?, ?);', [
    stateJson,
    checksum,
    Date.UTC(2026, 11, 12, 8, 0, 0),
  ]);
  const androidBytes = db.export();
  db.close();

  const okDecoded = await decodeSqliteBinaryDb(androidBytes);
  assert.equal(okDecoded.ok, true);
  if (okDecoded.ok) {
    assert.equal(okDecoded.state.branches.length, seed.branches.length);
    assert.equal(okDecoded.metadata.checksumSha256, checksum);
  }

  const badDb = new SQL.Database();
  badDb.run('CREATE TABLE erp_state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL, checksum TEXT NOT NULL, updated_at INTEGER NOT NULL);');
  badDb.run('INSERT INTO erp_state (id, payload, checksum, updated_at) VALUES (1, ?, ?, ?);', [
    stateJson,
    'tampered_hash',
    Date.UTC(2026, 11, 12, 8, 0, 0),
  ]);
  const tamperedBytes = badDb.export();
  badDb.close();

  const badDecoded = await decodeSqliteBinaryDb(tamperedBytes);
  assert.equal(badDecoded.ok, false);
});

test('buildSupabaseUpsertRow populates NOT NULL columns for all 16 syncable tables including users/branches/roles/employees/invoices', () => {
  for (const tbl of SYNCABLE_TABLE_NAMES) {
    const row = buildSupabaseUpsertRow({
      tableName: tbl,
      parsedPayload: {
        id: `rec-${tbl}`,
        branchId: 'br-1',
        type: tbl === 'returns' ? 'sale_return' : 'sale',
        phone: tbl === 'users' ? '' : '777123456',
      },
      recordId: `rec-${tbl}`,
      globalId: `gid-${tbl}`,
      ownerUserId: 'tenant-owner-1',
      tenantId: 'tenant-owner-1',
      branchId: 'br-1',
      nowIso: '2026-12-12T10:00:00.000Z',
      trustedMs: 1797000000000,
    });
    assert.equal(row.global_id, `gid-${tbl}`);
    assert.equal(row.tenant_id, 'tenant-owner-1');
    assert.equal(row.user_id, 'tenant-owner-1');
    assert.ok(row.payload_json && typeof row.payload_json === 'object');
  }

  const userRow = buildSupabaseUpsertRow({
    tableName: 'users',
    parsedPayload: { id: 'u1', username: 'ali', phone: '' },
    recordId: 'u1',
    globalId: 'gid-u1',
    ownerUserId: 'owner-1',
    tenantId: 'owner-1',
    branchId: 'br-1',
    nowIso: '2026-12-12T10:00:00.000Z',
    trustedMs: 1797000000000,
  });
  assert.equal(userRow.full_name, 'ali');
  assert.equal(userRow.phone, null);

  const brRow = buildSupabaseUpsertRow({
    tableName: 'branches',
    parsedPayload: { id: 'b2', branchJoinKey: 'br abcd 1234', branchPrefix: 'B2', docNumberRangeStart: 200000, docNumberRangeEnd: 299999 },
    recordId: 'b2',
    globalId: 'gid-b2',
    ownerUserId: 'owner-1',
    tenantId: 'owner-1',
    branchId: 'b2',
    nowIso: '2026-12-12T10:00:00.000Z',
    trustedMs: 1797000000000,
  });
  assert.equal(brRow.code, 'BR-01');
  assert.equal(brRow.name, 'فرع');
  assert.equal(brRow.branch_join_key, 'BR-ABCD-1234');
  assert.equal(brRow.doc_number_range_start, 200000);
});

test('runCloudSyncAll handles sb_publishable_ key safely, retries once on 401 via token refresh, and verifies branch join keys remotely', async () => {
  installMemoryStorage();
  const seed = createSeedState();
  const cust = { ...seed.customers[0], globalId: 'gid-401-retry', syncFlag: 0 as const };
  const outbox = enqueueOutboxEntry([], {
    tableName: 'customers',
    operation: 'INSERT',
    recordId: cust.id,
    globalId: cust.globalId,
    payload: cust,
    userId: 'owner-uid-401',
    branchId: seed.branches[0].id,
    nowIso: '2026-12-12T10:00:00.000Z',
  });

  const seenHeaders: Array<Record<string, string>> = [];
  let postAttempt = 0;
  let refreshCalls = 0;

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const hdrs = (init?.headers || {}) as Record<string, string>;
    seenHeaders.push(hdrs);

    if (url.includes('/rest/v1/rpc/verify_and_join_branch')) {
      return new Response(
        JSON.stringify({
          ok: true,
          tenant_id: 'owner-uid-401',
          user_id: 'owner-uid-401',
          branch: { ...seed.branches[0], branchJoinKey: 'BR-7788-99AA' },
          branches: [seed.branches[0]],
          roles: [],
          employees: [],
          users: [],
          subscription: { status: 'active', endDate: '2028-01-01' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'POST' && url.includes('/rest/v1/customers')) {
      postAttempt++;
      if (postAttempt === 1) {
        return new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 });
      }
      return new Response(null, { status: 204 });
    }
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const syncRes = await runCloudSyncAll({
    state: {
      ...seed,
      customers: [cust],
      syncOutbox: outbox,
      settings: {
        ...seed.settings,
        syncConfig: {
          orgId: 'ORG-PUB',
          orgSyncEmail: 'owner@test.com',
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
          cloudUserId: 'owner-uid-401',
          supabaseUrl: 'https://ysgiftuthmsztoedqeyy.supabase.co',
          supabaseAnonKey: DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        },
      },
    },
    isOnline: true,
    fetchImpl: mockFetch,
    onRefreshToken: async () => {
      refreshCalls++;
      return { accessToken: 'fresh-jwt-access-token' };
    },
  });

  assert.equal(syncRes.mode, 'synced');
  assert.equal(refreshCalls, 1);
  assert.equal(postAttempt, 2);
  // First attempt had sb_publishable_ key so Authorization must NOT be Bearer sb_publishable_...
  assert.equal(seenHeaders[0]?.apikey, DEFAULT_SUPABASE_PUBLISHABLE_KEY);
  assert.equal(seenHeaders[0]?.Authorization, undefined);
  // Retried attempt uses refreshed JWT Bearer token
  assert.equal(seenHeaders[1]?.Authorization, 'Bearer fresh-jwt-access-token');

  const joinRes = await verifyBranchJoinKeyRemote({
    joinKey: 'br 7788 99aa',
    fetchImpl: mockFetch,
  });
  assert.equal(joinRes.ok, true);
  if (joinRes.ok) {
    assert.equal(joinRes.tenantId, 'owner-uid-401');
    assert.equal(joinRes.branch.branchJoinKey, 'BR-7788-99AA');
  }
});

test('buildSupabaseUpsertRow strips raw password/pin fields on push and verifyOwnerPortalCredentials recognizes owner email/phone', async () => {
  const pushedUser = buildSupabaseUpsertRow({
    tableName: 'users',
    parsedPayload: {
      id: 'usr-sec-1',
      username: 'cashier1',
      password: 'plaintext-password',
      pin: '1234',
      fullName: 'كاشير أمن',
      role: 'junior',
      branchId: 'br-1',
    },
    recordId: 'usr-sec-1',
    globalId: 'gid-usr-sec-1',
    ownerUserId: 'tenant-1',
    tenantId: 'tenant-1',
    branchId: 'br-1',
    nowIso: '2026-12-12T10:00:00.000Z',
    trustedMs: 1797000000000,
  });
  const payload = pushedUser.payload_json as Record<string, unknown>;
  assert.equal(payload.password, undefined);
  assert.equal(payload.pin, undefined);
  assert.equal(payload.username, 'cashier1');

  const { verifyUnifiedOwnerCredentials, hashOwnerPortalPassword } = await import('./erpHelpers');
  const testHash = hashOwnerPortalPassword('OwnerSecret#2026');
  const byEmail = verifyUnifiedOwnerCredentials({
    identifier: 'mstfyahmed737@gmail.com',
    password: 'OwnerSecret#2026',
    expectedPasswordHash: testHash,
  });
  assert.equal(byEmail.ok, true);

  const byPhone = verifyUnifiedOwnerCredentials({
    identifier: '737216610',
    password: 'OwnerSecret#2026',
    expectedPasswordHash: testHash,
  });
  assert.equal(byPhone.ok, true);
});

test('derivePhoneAuthEmail and registerOwnerAccountInState work cleanly even when email is omitted', () => {
  const seed = createSeedState();
  assert.equal(derivePhoneAuthEmail('+967', '777 123 456'), 'u777123456@alkahlani.app');

  const res = registerOwnerAccountInState({
    state: seed,
    fullName: 'صالح العبدلي',
    countryCode: '+967',
    phone: '777987654',
    password: 'StrongPassword99',
    storeName: 'متجر العبدلي',
  });
  assert.equal(res.ok, true);
  assert.ok(res.ownerUser);
  assert.equal(res.ownerUser.email, 'u777987654@alkahlani.app');
  assert.equal(res.nextState?.settings.syncConfig?.orgSyncEmail, 'u777987654@alkahlani.app');
});

test('one-time UUID token normalization, branches upsert one_time_join_token, and remote bundle unpacking', async () => {
  const rawUuid = '  550E8400-e29b-41d4-A716-446655440000  ';
  const normalized = normalizeBranchJoinKey(rawUuid);
  assert.equal(normalized, '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(isValidOneTimeTokenFormat(normalized), true);
  assert.equal(isValidBranchJoinKeyFormat(normalized), true);
  assert.equal(isValidBranchJoinKeyFormat('br abcd 1234'), true);

  const branchRow = buildSupabaseUpsertRow({
    tableName: 'branches',
    parsedPayload: {
      id: 'br-token-1',
      name: 'فرع المكلا',
      oneTimeJoinToken: normalized,
      branchJoinKey: 'BR-MK11-2233',
    },
    recordId: 'br-token-1',
    globalId: 'gid-br-token-1',
    ownerUserId: 'tenant-mk',
    tenantId: 'tenant-mk',
    branchId: 'br-token-1',
    nowIso: '2026-12-12T10:00:00.000Z',
    trustedMs: 1797000000000,
  });
  assert.equal(branchRow.one_time_join_token, normalized);

  const whRow = buildSupabaseUpsertRow({
    tableName: 'warehouses',
    parsedPayload: { id: 'wh-1', name: 'مخزن المكلا', isPrimary: true },
    recordId: 'wh-1',
    globalId: 'gid-wh-1',
    ownerUserId: 'tenant-mk',
    tenantId: 'tenant-mk',
    branchId: 'br-token-1',
    nowIso: '2026-12-12T10:00:00.000Z',
    trustedMs: 1797000000000,
  });
  assert.equal(whRow.name, 'مخزن المكلا');
  assert.equal(whRow.is_primary, true);

  const seed = createSeedState();
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        used_one_time: true,
        tenant_id: 'tenant-mk',
        user_id: 'tenant-mk',
        company: { companyName: 'متجر المكلا الحديث', phone: '777111222' },
        branch: { ...seed.branches[0], id: 'br-token-1', name: 'فرع المكلا' },
        branches: [{ ...seed.branches[0], id: 'br-token-1', name: 'فرع المكلا' }],
        warehouses: [{ id: 'wh-mk', branchId: 'br-token-1', name: 'مخزن المكلا', location: 'المكلا', isPrimary: true }],
        cashboxes: [{ id: 'cb-mk', branchId: 'br-token-1', name: 'صندوق المكلا', openingBalance: 0, balance: 0, isPrimary: true }],
        customers: [seed.customers[0]],
        items: [seed.items[0]],
        roles: [],
        employees: [],
        users: [],
        subscription: { status: 'active', endDate: '2029-01-01', maxBranches: 5 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const bundle = await verifyBranchJoinKeyRemote({
    joinKey: normalized,
    fetchImpl: mockFetch,
  });
  assert.equal(bundle.ok, true);
  if (bundle.ok) {
    assert.equal(bundle.usedOneTime, true);
    assert.equal(bundle.company?.companyName, 'متجر المكلا الحديث');
    assert.equal(bundle.warehouses.length, 1);
    assert.equal(bundle.cashboxes.length, 1);
    assert.equal(bundle.customers.length, 1);
    assert.equal(bundle.items.length, 1);
  }
});

test('mergeCloudSyncOutcomeIntoLatestState preserves local branches and outbox entries created while sync was in flight', async () => {
  installMemoryStorage();
  const seed = createSeedState();
  const initialCust = {
    ...seed.customers[0],
    globalId: 'gid-cust-before-sync',
    syncFlag: 0 as const,
    updatedAt: '2026-12-12T10:00:00.000Z',
  };
  const outboxBefore = enqueueOutboxEntry([], {
    tableName: 'customers',
    operation: 'INSERT',
    recordId: initialCust.id,
    globalId: initialCust.globalId,
    payload: initialCust,
    userId: 'owner-uid-merge',
    branchId: seed.branches[0].id,
    nowIso: '2026-12-12T10:00:00.000Z',
  });
  const snapshotBefore = {
    ...seed,
    customers: [initialCust],
    syncOutbox: outboxBefore,
    settings: {
      ...seed.settings,
      syncConfig: {
        orgId: 'ORG-MERGE',
        orgSyncEmail: 'merge@test.com',
        deviceRole: 'hq_admin' as const,
        lateEditMergePolicy: 'freeze_for_review' as const,
        cloudUserId: 'owner-uid-merge',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'demo-anon-key',
      },
    },
  };

  const mockFetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  const outcome = await runCloudSyncAll({
    state: snapshotBefore,
    isOnline: true,
    fetchImpl: mockFetch,
    nowMs: Date.UTC(2026, 11, 12, 10, 5, 0),
  });

  // Simulate user creating a new branch WHILE sync was in flight
  const concurrentBranch = {
    ...seed.branches[0],
    id: 'br-concurrent-ibb',
    globalId: 'gid-concurrent-ibb',
    code: 'BR-02',
    name: 'فرع إب المستمر',
    syncFlag: 0 as const,
    updatedAt: '2026-12-12T10:05:05.000Z',
  };
  const latestLocalState = {
    ...snapshotBefore,
    branches: [...snapshotBefore.branches, concurrentBranch],
    syncOutbox: enqueueOutboxEntry(snapshotBefore.syncOutbox, {
      tableName: 'branches',
      operation: 'INSERT',
      recordId: concurrentBranch.id,
      globalId: concurrentBranch.globalId,
      payload: concurrentBranch,
      userId: 'owner-uid-merge',
      branchId: concurrentBranch.id,
      nowIso: '2026-12-12T10:05:05.000Z',
    }),
  };

  const merged = mergeCloudSyncOutcomeIntoLatestState(latestLocalState, outcome);
  assert.equal(merged.branches.length, snapshotBefore.branches.length + 1);
  assert.ok(merged.branches.some((b) => b.id === 'br-concurrent-ibb'));
  assert.equal(merged.customers.find((c) => c.id === initialCust.id)?.syncFlag, 1);
  assert.equal(merged.syncOutbox?.length, 1);
  assert.equal(merged.syncOutbox?.[0].recordId, 'br-concurrent-ibb');
});




