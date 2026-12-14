import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countMarkerDigits,
  evaluateSubscriptionAccess,
  generateBranchJoinKey,
  generateHardwareLicenseKey,
  getExpectedDigitCounts,
  hashMasterKey,
  isValidBranchJoinKeyFormat,
  normalizeBranchJoinKey,
  validateHardwareLicenseKey,
} from './licenseEngine';

const FP_CLIENT_A = 'YE-8F4A-2C91-D3E7';
const FP_CLIENT_B = 'YE-1122-AABB-CCDD';
const TEST_SECRET = 'TEST-SECRET-KEY-YE-2026';

test('1-year key encodes exact scattered digit counts (5:2, 7:2, 8:3, 9:0) and validates on bound device', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 1,
    issueDate: '2026-12-06',
    nonce: 'ABCD',
    secret: TEST_SECRET,
  });

  assert.equal(gen.years, 1);
  assert.equal(gen.expiresAt, '2027-12-06');
  assert.deepEqual(gen.digitCounts, { '5': 2, '7': 2, '8': 3, '9': 0 });

  const rawBody = gen.key.replace(/^ALK-/, '').replace(/-/g, '');
  assert.deepEqual(countMarkerDigits(rawBody), { '5': 2, '7': 2, '8': 3, '9': 0 });

  const check = validateHardwareLicenseKey({
    key: gen.key,
    currentDeviceFingerprint: FP_CLIENT_A,
    referenceDate: '2026-12-06',
    secret: TEST_SECRET,
  });
  assert.equal(check.valid, true);
  assert.equal(check.isMaster, false);
  assert.equal(check.years, 1);
  assert.equal(check.daysRemaining, 365);
});

test('4-year key encodes exact scattered digit counts (5:5, 7:8, 8:6, 9:4) and validates cleanly', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 4,
    issueDate: '2026-12-06',
    nonce: 'WXYZ',
    secret: TEST_SECRET,
  });

  assert.deepEqual(getExpectedDigitCounts(4), { '5': 5, '7': 8, '8': 6, '9': 4 });
  const rawBody = gen.key.replace(/^ALK-/, '').replace(/-/g, '');
  assert.deepEqual(countMarkerDigits(rawBody), { '5': 5, '7': 8, '8': 6, '9': 4 });

  const check = validateHardwareLicenseKey({
    key: gen.key.toLowerCase().replace(/-/g, ' '), // resilient to spaces/lowercase
    currentDeviceFingerprint: FP_CLIENT_A,
    referenceDate: '2028-12-06',
    secret: TEST_SECRET,
  });
  assert.equal(check.valid, true);
  assert.equal(check.years, 4);
  assert.ok((check.daysRemaining ?? 0) > 700);
});

test('Multi-device support allows valid license keys to activate across branch devices without hardware lock', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 2,
    issueDate: '2026-12-06',
    secret: TEST_SECRET,
  });

  const checkOther = validateHardwareLicenseKey({
    key: gen.key,
    currentDeviceFingerprint: FP_CLIENT_B,
    referenceDate: '2026-12-06',
    secret: TEST_SECRET,
  });
  assert.equal(checkOther.valid, true);
  assert.equal(checkOther.years, 2);
});

test('Tampering with extra marker digit or swapped positions is rejected', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 1,
    issueDate: '2026-12-06',
    nonce: 'KLMN',
    secret: TEST_SECRET,
  });

  // Adding an extra '5'
  const extraDigit = validateHardwareLicenseKey({
    key: `${gen.key}5`,
    currentDeviceFingerprint: FP_CLIENT_A,
    referenceDate: '2026-12-06',
    secret: TEST_SECRET,
  });
  assert.equal(extraDigit.valid, false);
  assert.equal(extraDigit.reason, 'digit_signature_mismatch');

  // Swapping adjacent characters where one is a marker digit
  const rawBody = gen.key.replace(/^ALK-/, '').replace(/-/g, '');
  const idx = rawBody.indexOf('7');
  const swapIdx = idx === 0 ? 1 : idx - 1;
  const arr = rawBody.split('');
  [arr[idx], arr[swapIdx]] = [arr[swapIdx], arr[idx]];
  const swapped = `ALK-${arr.join('')}`;
  if (swapped.replace(/-/g, '') !== gen.key.replace(/-/g, '')) {
    const swapRes = validateHardwareLicenseKey({
      key: swapped,
      currentDeviceFingerprint: FP_CLIENT_A,
      referenceDate: '2026-12-06',
      secret: TEST_SECRET,
    });
    assert.equal(swapRes.valid, false);
  }
});

test('Expired key fails validation after duration ends', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 1,
    issueDate: '2025-01-01',
    secret: TEST_SECRET,
  });

  const expired = validateHardwareLicenseKey({
    key: gen.key,
    currentDeviceFingerprint: FP_CLIENT_A,
    referenceDate: '2026-01-05',
    secret: TEST_SECRET,
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired');
});

test('Master Admin Key bypasses device binding and expiry on ANY device', () => {
  const customMaster = 'MY-SECRET-MASTER-KEY-775588';
  const customHash = hashMasterKey(customMaster);

  const res = validateHardwareLicenseKey({
    key: customMaster,
    currentDeviceFingerprint: 'YE-COMPLETELY-NEW-9999',
    referenceDate: '2040-01-01',
    masterKeyHash: customHash,
  });
  assert.equal(res.valid, true);
  assert.equal(res.isMaster, true);
  assert.equal(res.reason, 'master_admin');
});

test('Validates keys pasted with Arabic-Indic digits, zero-width RTL marks, newlines, and O/I typos', () => {
  const fp64 = 'ALK-9A3F-7C12-88B4-E05D';
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: fp64,
    years: 3,
    issueDate: '2026-12-06',
    nonce: 'ABCD',
    secret: TEST_SECRET,
  });

  const toArabicDigits = (s: string) =>
    s.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

  const messyKey = `\u200f  ${toArabicDigits(gen.key).replace(/-/g, '\n')
    .replace(/٠/g, 'O')}  \u200e`;
  const messyFp = `\u200falk 9a3f 7c12 ٨٨b4 e05d\u200b`;

  const res = validateHardwareLicenseKey({
    key: messyKey,
    currentDeviceFingerprint: messyFp,
    referenceDate: '2026-12-07',
    secret: TEST_SECRET,
  });
  assert.equal(res.valid, true);
  assert.equal(res.years, 3);
});

test('Rejects activation when system clock is rolled backward (clock_tampered)', () => {
  const gen = generateHardwareLicenseKey({
    deviceFingerprint: FP_CLIENT_A,
    years: 1,
    issueDate: '2026-01-01',
    secret: TEST_SECRET,
  });

  const res = validateHardwareLicenseKey({
    key: gen.key,
    currentDeviceFingerprint: FP_CLIENT_A,
    referenceDate: '2026-05-01',
    lastSeenEpochDay: 800, // much later than 2026-05-01
    secret: TEST_SECRET,
  });
  assert.equal(res.valid, false);
  assert.equal(res.reason, 'clock_tampered');
});

test('Branch join key generator & normalizer (BR-XXXX-XXXX) and subscription access enforcement', () => {
  const k1 = generateBranchJoinKey();
  const k2 = generateBranchJoinKey();
  assert.match(k1, /^BR-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.notEqual(k1, k2);
  assert.equal(isValidBranchJoinKeyFormat(k1), true);
  assert.equal(normalizeBranchJoinKey('\u200f br ١٢٣٤ abcd '), 'BR-1234-ABCD');
  assert.equal(isValidBranchJoinKeyFormat('BR1234ABCD'), true);

  assert.equal(
    evaluateSubscriptionAccess({ status: 'active', endDate: '2027-12-31', maxBranches: 3 }, '2026-12-12', 2).ok,
    true
  );
  assert.equal(
    evaluateSubscriptionAccess({ status: 'suspended', endDate: '2027-12-31' }, '2026-12-12').reason,
    'suspended'
  );
  assert.equal(
    evaluateSubscriptionAccess({ status: 'active', endDate: '2026-01-01' }, '2026-12-12').reason,
    'expired'
  );
  assert.equal(
    evaluateSubscriptionAccess({ status: 'active', endDate: '2027-12-31', maxBranches: 2 }, '2026-12-12', 3).reason,
    'branch_limit'
  );
});


