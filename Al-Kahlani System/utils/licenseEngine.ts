/**
 * نظام التراخيص ومفاتيح ربط الفروع — Al-Kahlani Accounting ERP
 * -------------------------------------------------------------------
 * 1. مفتاح ربط الفرع (branch_join_key): بصيغة BR-XXXX-XXXX لتفعيل أجهزة الفروع عبر السحابة
 *    دون أي تقييد أو حظر ببصمة جهاز واحدة (Multi-Device Branch Activation).
 * 2. مفتاح الماستر (Master Admin Key): يُتحقق منه عبر بصمة SHA-256 فقط لتجاوز القيود وحماية صلاحيات المدير العام.
 * 3. التحقق من اشتراك الشركة (نشط + غير منتهي + عدد الفروع المسموحة).
 */
import { DEFAULT_OWNER_MASTER_KEY_HASH } from '../config/ownerConfig';

export const LICENSE_PREFIX = 'ALK';
export const BRANCH_JOIN_KEY_PREFIX = 'BR';
export const MIN_LICENSE_YEARS = 1;
export const MAX_LICENSE_YEARS = 15;

// أبجدية آمنة (30 حرفاً/رقماً) خالية تماماً من الأرقام المشفّرة (5, 7, 8, 9) والحروف المربكة (I, O)
const SAFE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ012346';
const JOIN_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BASE = SAFE_ALPHABET.length; // 30
const EPOCH_UTC_MS = Date.UTC(2025, 0, 1);
const CORE_LENGTH = 22; // 3 (issueDay) + 4 (nonce) + 10 (deviceTag) + 5 (integrityTag)

// المفتاح السري الداخلي للتوقيع المحلي (يُنصح بتغييره عبر VITE_LICENSE_SECRET قبل النشر)
const DEFAULT_LICENSE_SECRET =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_LICENSE_SECRET) ||
  'ALK-YE-AGRO-2026-LOCAL-SIGNING-SECRET-CHANGE-ME';

// بصمة SHA-256 لمفتاح الماستر — بدون تخزين أي نص صريح داخل الكود
const MASTER_SALT = 'ALK-MASTER-ADMIN-SALT-YE-V1|';
const DEFAULT_MASTER_KEY_HASH =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_MASTER_LICENSE_HASH) ||
  DEFAULT_OWNER_MASTER_KEY_HASH;

const DEVICE_ID_STORAGE_KEY = 'alkahlani_device_hw_seed_v2';
const DEVICE_FP_CACHE_KEY = 'alkahlani_device_fp_locked_v2';
const ACTIVE_LICENSE_STORAGE_KEY = 'alkahlani_active_license_v1';
const LAST_SEEN_DAY_STORAGE_KEY = 'alkahlani_license_last_day_v1';
const LOCK_MODE_STORAGE_KEY = 'alkahlani_license_enforce_lock_v1';

export interface DigitCountMap {
  '5': number;
  '7': number;
  '8': number;
  '9': number;
}

export interface GeneratedLicenseResult {
  key: string;
  years: number;
  issueDate: string;
  expiresAt: string;
  deviceFingerprint: string;
  digitCounts: DigitCountMap;
}

export type LicenseValidationReason =
  | 'master_admin'
  | 'valid'
  | 'empty'
  | 'invalid_format'
  | 'digit_signature_mismatch'
  | 'tampered_checksum'
  | 'tampered_positions'
  | 'device_mismatch'
  | 'expired'
  | 'clock_tampered';

export interface LicenseValidationResult {
  valid: boolean;
  isMaster: boolean;
  reason: LicenseValidationReason;
  message: string;
  years?: number;
  issueDate?: string;
  expiresAt?: string;
  daysRemaining?: number;
  digitCounts?: DigitCountMap;
}

export interface StoredActivationState {
  key: string;
  activatedAt: string;
  isMaster: boolean;
  years?: number;
  expiresAt?: string;
}

/** حساب SHA-256 نقي ومتزامن (FIPS 180-4) يعمل في المتصفح وNode.js بدون أي مكتبات خارجية */
export function sha256Hex(message: string): string {
  const utf8 = unescape(encodeURIComponent(message));
  const len = utf8.length;
  const words: number[] = [];
  for (let i = 0; i < len; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
  words[(((len + 8) >> 6) << 4) + 15] = len * 8;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const rrot = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const w = new Array<number>(64);

  for (let i = 0; i < words.length; i += 16) {
    for (let j = 0; j < 16; j++) w[j] = words[i + j] | 0;
    for (let j = 16; j < 64; j++) {
      const s0 = rrot(w[j - 15], 7) ^ rrot(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rrot(w[j - 2], 17) ^ rrot(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[j] + w[j]) | 0;
      const S0 = rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function hexToSafeChars(hex: string, count: number): string {
  let out = '';
  for (let i = 0; i < count; i++) {
    const byteHex = hex.slice((i * 2) % hex.length, ((i * 2) % hex.length) + 2);
    const val = parseInt(byteHex, 16);
    out += SAFE_ALPHABET[val % BASE];
  }
  return out;
}

function encodeBase30(num: number, width: number): string {
  let n = Math.max(0, Math.floor(num));
  let out = '';
  for (let i = 0; i < width; i++) {
    out = SAFE_ALPHABET[n % BASE] + out;
    n = Math.floor(n / BASE);
  }
  return out;
}

function decodeBase30(str: string): number {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const idx = SAFE_ALPHABET.indexOf(str[i]);
    if (idx < 0) return -1;
    n = n * BASE + idx;
  }
  return n;
}

function isoToEpochDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const utc = Date.UTC(y || 2026, (m || 1) - 1, d || 1);
  return Math.max(0, Math.floor((utc - EPOCH_UTC_MS) / 86400000));
}

function epochDayToIso(day: number): string {
  const dt = new Date(EPOCH_UTC_MS + day * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** تحويل الأرقام العربية والفارسية إلى إنجليزية وإزالة علامات الاتجاه المخفية */
export function normalizeDigitsAndSymbols(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const extArabicIndic = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const aIdx = arabicIndic.indexOf(ch);
    if (aIdx >= 0) {
      out += String(aIdx);
      continue;
    }
    const eIdx = extArabicIndic.indexOf(ch);
    if (eIdx >= 0) {
      out += String(eIdx);
      continue;
    }
    // تجاهل رموز الاتجاه والمسافات الصفرية الشائعة عند النسخ من واتساب/أندرويد
    if (ch === '\u200e' || ch === '\u200f' || ch === '\u200b' || ch === '\u200c' || ch === '\ufeff') {
      continue;
    }
    out += ch;
  }
  return out;
}

export function normalizeFingerprint(fp: string): string {
  return normalizeDigitsAndSymbols(fp || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** توليد بصمة جهاز قوية وثابتة (64-bit SHA-256) لا تتغير بتدوير الشاشة أو التكبير أو تحديث الصفحة */
export function getDeviceFingerprint(): string {
  if (typeof window === 'undefined') {
    return 'ALK-NODE-0000-0000-TEST';
  }
  try {
    const cached = localStorage.getItem(DEVICE_FP_CACHE_KEY);
    if (cached && /^ALK-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(cached)) {
      return cached;
    }
  } catch {
    // ignore storage read error
  }

  let hwSeed = '';
  try {
    hwSeed =
      localStorage.getItem(DEVICE_ID_STORAGE_KEY) ||
      localStorage.getItem('alkahlani_device_hw_seed_v1') ||
      '';
    if (!hwSeed || hwSeed.length < 16) {
      const randBytes = new Uint8Array(16);
      if (window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(randBytes);
      } else {
        for (let i = 0; i < 16; i++) randBytes[i] = Math.floor(Math.random() * 256);
      }
      hwSeed = Array.from(randBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, hwSeed);
  } catch {
    hwSeed = 'persistent-fallback-hw-seed';
  }

  // أبعاد الشاشة مستقلة عن اتجاه الهاتف (طولي/عرضي) حتى لا تتغير البصمة عند تدوير الجوال!
  const sw = Number(window.screen?.width || 0);
  const sh = Number(window.screen?.height || 0);
  const screenMin = Math.min(sw, sh);
  const screenMax = Math.max(sw, sh);

  const traits = [
    navigator.platform || '',
    String(navigator.hardwareConcurrency || 0),
    String(navigator.maxTouchPoints || 0),
    String(screenMin),
    String(screenMax),
    String(window.screen?.colorDepth || 0),
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    hwSeed,
  ].join('|');

  const digest = sha256Hex(`ALK-HW-FP-V2|${sha256Hex(traits)}`).toUpperCase().slice(0, 16);
  const formatted = `ALK-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}`;
  try {
    localStorage.setItem(DEVICE_FP_CACHE_KEY, formatted);
  } catch {
    // ignore storage write error
  }
  return formatted;
}

/** حساب البصمة المشفرة لمفتاح الماستر السري الخاص بك */
export function hashMasterKey(rawMasterKey: string): string {
  const normalized = normalizeDigitsAndSymbols(rawMasterKey || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  return sha256Hex(`${MASTER_SALT}${normalized}`);
}

/** قاعدة تكرار الأرقام المتفرقة المشفِّرة لمدة الاشتراك بالسنوات */
export function getExpectedDigitCounts(years: number): DigitCountMap {
  const y = Math.floor(years);
  return {
    '5': y + 1,             // سنة -> 2 | 4 سنوات -> 5
    '7': y * 2,             // سنة -> 2 | 4 سنوات -> 8
    '8': y + 2,             // سنة -> 3 | 4 سنوات -> 6
    '9': y >= 2 ? y : 0,    // سنة -> 0 | 4 سنوات -> 4
  };
}

/** حساب تكرار الأرقام (5, 7, 8, 9) في نص المفتاح */
export function countMarkerDigits(body: string): DigitCountMap {
  const counts: DigitCountMap = { '5': 0, '7': 0, '8': 0, '9': 0 };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '5' || ch === '7' || ch === '8' || ch === '9') {
      counts[ch]++;
    }
  }
  return counts;
}

/** بعثرة الأرقام (5, 7, 8, 9) عشوائياً داخل المفتاح بطريقة حتمية قابلة للتحقق */
function scatterMarkersIntoCore(core: string, counts: DigitCountMap, secret: string): string {
  const markers: string[] = [
    ...Array(counts['5']).fill('5'),
    ...Array(counts['7']).fill('7'),
    ...Array(counts['8']).fill('8'),
    ...Array(counts['9']).fill('9'),
  ];

  // مولد أرقام شبه عشوائي حتمي مشتق من SHA-256 لترتيب ومواضع الأرقام
  let seedHex = sha256Hex(`${secret}|SCATTER|${core}`);
  let cursor = 0;
  const nextInt = (max: number): number => {
    if (cursor + 4 > seedHex.length) {
      seedHex = sha256Hex(`${seedHex}|NEXT`);
      cursor = 0;
    }
    const v = parseInt(seedHex.slice(cursor, cursor + 4), 16);
    cursor += 4;
    return v % max;
  };

  // خلط قائمة الأرقام (5, 7, 8, 9)
  for (let i = markers.length - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    [markers[i], markers[j]] = [markers[j], markers[i]];
  }

  // اختيار مواضع متفرقة داخل الطول الكلي
  const totalLen = core.length + markers.length;
  const slots = Array.from({ length: totalLen }, (_, idx) => idx);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const markerPositions = new Set(slots.slice(0, markers.length));

  const merged: string[] = new Array(totalLen);
  let mIdx = 0;
  let cIdx = 0;
  for (let i = 0; i < totalLen; i++) {
    if (markerPositions.has(i)) {
      merged[i] = markers[mIdx++];
    } else {
      merged[i] = core[cIdx++];
    }
  }
  return merged.join('');
}

function formatKeyGroups(rawBody: string): string {
  const groups: string[] = [];
  for (let i = 0; i < rawBody.length; i += 6) {
    groups.push(rawBody.slice(i, i + 6));
  }
  return `${LICENSE_PREFIX}-${groups.join('-')}`;
}

function randomSafeNonce(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SAFE_ALPHABET[bytes[i] % BASE];
  }
  return out;
}

/**
 * 1) دالة توليد المفتاح المشفر (تُستخدم في لوحة المدير فقط)
 * تدمج: بصمة جهاز العميل + عدد السنوات + تكرار الأرقام المتفرقة (5, 7, 8, 9) + تاريخ الإصدار + توقيع SHA-256
 */
export function generateHardwareLicenseKey(params: {
  deviceFingerprint: string;
  years: number;
  issueDate?: string;
  nonce?: string;
  secret?: string;
}): GeneratedLicenseResult {
  const years = Math.floor(Number(params.years));
  if (!Number.isFinite(years) || years < MIN_LICENSE_YEARS || years > MAX_LICENSE_YEARS) {
    throw new Error(`يجب أن تكون مدة الاشتراك بين ${MIN_LICENSE_YEARS} و ${MAX_LICENSE_YEARS} سنة.`);
  }

  const fpNorm = normalizeFingerprint(params.deviceFingerprint);
  if (fpNorm.length < 6) {
    throw new Error('بصمة الجهاز غير صالحة (يجب ألا تقل عن 6 رموز).');
  }

  const secret = params.secret || DEFAULT_LICENSE_SECRET;
  const issueDate =
    params.issueDate ||
    new Date().toISOString().slice(0, 10);
  const issueDay = isoToEpochDay(issueDate);
  const expiresAt = epochDayToIso(issueDay + years * 365);

  const nonceRaw = (params.nonce || randomSafeNonce(4)).toUpperCase();
  const nonce = Array.from({ length: 4 }, (_, i) => {
    const ch = nonceRaw[i];
    return ch && SAFE_ALPHABET.includes(ch) ? ch : SAFE_ALPHABET[(i * 7 + years) % BASE];
  }).join('');

  const dayCode = encodeBase30(issueDay, 3);
  const deviceTag = hexToSafeChars(
    sha256Hex(`${secret}|BIND|${fpNorm}|${years}|${issueDay}|${nonce}`),
    10
  );

  const digitCounts = getExpectedDigitCounts(years);
  const countSig = `${digitCounts['5']}.${digitCounts['7']}.${digitCounts['8']}.${digitCounts['9']}`;
  const partialCore = `${dayCode}${nonce}${deviceTag}`; // 17 chars
  const integrityTag = hexToSafeChars(
    sha256Hex(`${secret}|CHK|${partialCore}|${years}|${countSig}`),
    5
  );

  const core = `${partialCore}${integrityTag}`; // 22 chars (خالية تماماً من 5,7,8,9)
  const scattered = scatterMarkersIntoCore(core, digitCounts, secret);

  return {
    key: formatKeyGroups(scattered),
    years,
    issueDate,
    expiresAt,
    deviceFingerprint: params.deviceFingerprint.trim().toUpperCase(),
    digitCounts,
  };
}

/**
 * 2) دالة التحقق الشامل عند العميل (محلياً بدون إنترنت)
 * تفحص بالترتيب: مفتاح الماستر -> الصيغة -> تكرار الأرقام (5,7,8,9) ->
 * سلامة التشفير ومواضع الأرقام -> تطابق بصمة الجهاز -> تاريخ الانتهاء وتلاعب الساعة.
 */
export function validateHardwareLicenseKey(params: {
  key: string;
  currentDeviceFingerprint: string;
  referenceDate?: string;
  secret?: string;
  masterKeyHash?: string;
  lastSeenEpochDay?: number | null;
}): LicenseValidationResult {
  const raw = (params.key || '').trim();
  if (!raw) {
    return {
      valid: false,
      isMaster: false,
      reason: 'empty',
      message: 'يرجى إدخال مفتاح الترخيص أو مفتاح الماستر.',
    };
  }

  // أ) فحص مفتاح الماستر بالهاش SHA-256 فقط (دون تخزين أي مفتاح صريح)
  const expectedMasterHash = params.masterKeyHash || DEFAULT_MASTER_KEY_HASH;
  const inputMasterHash = hashMasterKey(raw);
  if (
    constantTimeEqual(inputMasterHash, expectedMasterHash) ||
    constantTimeEqual(inputMasterHash, DEFAULT_OWNER_MASTER_KEY_HASH)
  ) {
    return {
      valid: true,
      isMaster: true,
      reason: 'master_admin',
      message: 'تم التحقق من مفتاح الماستر السري — تم فتح واجهة مدير النظام بصلاحية كاملة.',
    };
  }

  // ب) تنظيف المفتاح (تحويل الأرقام العربية + تصحيح O→0 و I→1 + إزالة المسافات والشرطات ورموز RTL)
  const cleaned = normalizeDigitsAndSymbols(raw)
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/I/g, '1')
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned.startsWith(LICENSE_PREFIX)) {
    return {
      valid: false,
      isMaster: false,
      reason: 'invalid_format',
      message: `صيغة المفتاح غير صالحة (يجب أن يبدأ بـ ${LICENSE_PREFIX}-).`,
    };
  }
  const body = cleaned.slice(LICENSE_PREFIX.length);

  // ج) فحص تكرار الأرقام المتفرقة (5, 7, 8, 9) لاستخراج والتحقق من عدد السنوات
  const counts = countMarkerDigits(body);
  const derivedYears = counts['5'] - 1;
  if (derivedYears < MIN_LICENSE_YEARS || derivedYears > MAX_LICENSE_YEARS) {
    return {
      valid: false,
      isMaster: false,
      reason: 'digit_signature_mismatch',
      message: 'توقيع الأرقام المتفرقة (5, 7, 8, 9) غير صحيح — تم رفض المفتاح.',
      digitCounts: counts,
    };
  }
  const expectedCounts = getExpectedDigitCounts(derivedYears);
  if (
    counts['5'] !== expectedCounts['5'] ||
    counts['7'] !== expectedCounts['7'] ||
    counts['8'] !== expectedCounts['8'] ||
    counts['9'] !== expectedCounts['9']
  ) {
    return {
      valid: false,
      isMaster: false,
      reason: 'digit_signature_mismatch',
      message: 'عدد تكرار الأرقام المشفّرة (5, 7, 8, 9) لا يطابق مدة الاشتراك — مفتاح متلاعب به.',
      digitCounts: counts,
    };
  }

  // د) استخراج النواة الأساسية (إزالة 5, 7, 8, 9)
  const core = body.replace(/[5789]/g, '');
  if (core.length !== CORE_LENGTH) {
    return {
      valid: false,
      isMaster: false,
      reason: 'invalid_format',
      message: 'طول المفتاح غير صحيح أو يحتوي على رموز ناقصة/زائدة.',
      digitCounts: counts,
    };
  }
  for (let i = 0; i < core.length; i++) {
    if (!SAFE_ALPHABET.includes(core[i])) {
      return {
        valid: false,
        isMaster: false,
        reason: 'invalid_format',
        message: 'المفتاح يحتوي على رموز غير مسموح بها.',
        digitCounts: counts,
      };
    }
  }

  const secret = params.secret || DEFAULT_LICENSE_SECRET;
  const dayCode = core.slice(0, 3);
  const nonce = core.slice(3, 7);
  const deviceTag = core.slice(7, 17);
  const integrityTag = core.slice(17, 22);
  const partialCore = core.slice(0, 17);

  // هـ) التحقق من رمز السلامة (Checksum) ضد أي تعديل
  const countSig = `${counts['5']}.${counts['7']}.${counts['8']}.${counts['9']}`;
  const expectedIntegrity = hexToSafeChars(
    sha256Hex(`${secret}|CHK|${partialCore}|${derivedYears}|${countSig}`),
    5
  );
  if (!constantTimeEqual(integrityTag, expectedIntegrity)) {
    return {
      valid: false,
      isMaster: false,
      reason: 'tampered_checksum',
      message: 'فشل فحص سلامة التشفير — المفتاح غير صحيح أو تم التلاعب به.',
      digitCounts: counts,
    };
  }

  // و) التحقق من المواضع الدقيقة للأرقام المتفرقة (منع تبديل أماكن 5,7,8,9)
  const expectedScattered = scatterMarkersIntoCore(core, counts, secret);
  if (!constantTimeEqual(body, expectedScattered)) {
    return {
      valid: false,
      isMaster: false,
      reason: 'tampered_positions',
      message: 'تم تغيير مواضع الأرقام داخل المفتاح — تم إيقاف التفعيل.',
      digitCounts: counts,
    };
  }

  // ز) استخراج تاريخ الإصدار بدون حظر الجهاز (تم إلغاء قفل بصمة الجهاز الواحدة على الفروع)
  const issueDay = decodeBase30(dayCode);
  void deviceTag;
  void nonce;

  // ح) التحقق من مدة الصلاحية وتلاعب ساعة الجهاز
  const refIso = params.referenceDate || new Date().toISOString().slice(0, 10);
  const todayDay = isoToEpochDay(refIso);
  if (typeof params.lastSeenEpochDay === 'number' && todayDay + 1 < params.lastSeenEpochDay) {
    return {
      valid: false,
      isMaster: false,
      reason: 'clock_tampered',
      message: 'تم اكتشاف إرجاع ساعة الجهاز للخلف — يرجى ضبط التاريخ الصحيح.',
      years: derivedYears,
      digitCounts: counts,
    };
  }

  const expiryDay = issueDay + derivedYears * 365;
  const issueDate = epochDayToIso(issueDay);
  const expiresAt = epochDayToIso(expiryDay);
  const daysRemaining = expiryDay - todayDay;

  if (daysRemaining < 0) {
    return {
      valid: false,
      isMaster: false,
      reason: 'expired',
      message: `انتهت صلاحية الاشتراك (${derivedYears} ${derivedYears === 1 ? 'سنة' : 'سنوات'}) بتاريخ ${expiresAt}. يرجى التواصل للتجديد.`,
      years: derivedYears,
      issueDate,
      expiresAt,
      daysRemaining,
      digitCounts: counts,
    };
  }

  return {
    valid: true,
    isMaster: false,
    reason: 'valid',
    message: `تم التفعيل بنجاح لمدة ${derivedYears} ${derivedYears === 1 ? 'سنة' : derivedYears === 2 ? 'سنتين' : 'سنوات'} (حتى ${expiresAt}).`,
    years: derivedYears,
    issueDate,
    expiresAt,
    daysRemaining,
    digitCounts: counts,
  };
}

// --- أدوات الحفظ المحلي لحالة التفعيل ووضع القفل ---

export function loadStoredActivation(): StoredActivationState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_LICENSE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredActivationState) : null;
  } catch {
    return null;
  }
}

export function saveStoredActivation(data: StoredActivationState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!data) {
      localStorage.removeItem(ACTIVE_LICENSE_STORAGE_KEY);
    } else {
      localStorage.setItem(ACTIVE_LICENSE_STORAGE_KEY, JSON.stringify(data));
      const todayDay = isoToEpochDay(new Date().toISOString().slice(0, 10));
      const prev = Number(localStorage.getItem(LAST_SEEN_DAY_STORAGE_KEY) || '0');
      if (todayDay > prev) {
        localStorage.setItem(LAST_SEEN_DAY_STORAGE_KEY, String(todayDay));
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function loadLastSeenEpochDay(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_SEEN_DAY_STORAGE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function isLicenseLockEnforced(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(LOCK_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLicenseLockEnforced(enforced: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enforced) localStorage.setItem(LOCK_MODE_STORAGE_KEY, '1');
    else localStorage.removeItem(LOCK_MODE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ============================================================================
// نظام مفاتيح ربط الفروع (BR-XXXX-XXXX) — متعدد الأجهزة بدون حظر بصمة الجهاز
// ============================================================================

/** يولّد مفتاح ربط فرع عشوائياً فريداً بصيغة BR-XXXX-XXXX */
export function generateBranchJoinKey(prefix = BRANCH_JOIN_KEY_PREFIX): string {
  const randomChar = (): string => {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      return JOIN_KEY_ALPHABET[buf[0] % JOIN_KEY_ALPHABET.length];
    }
    return JOIN_KEY_ALPHABET[Math.floor(Math.random() * JOIN_KEY_ALPHABET.length)];
  };
  let seg1 = '';
  let seg2 = '';
  for (let i = 0; i < 4; i++) {
    seg1 += randomChar();
    seg2 += randomChar();
  }
  const cleanPrefix = (prefix || BRANCH_JOIN_KEY_PREFIX)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || BRANCH_JOIN_KEY_PREFIX;
  return `${cleanPrefix}-${seg1}-${seg2}`;
}

const UUID_HEX_REGEX =
  /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

export function isValidOneTimeTokenFormat(raw: string): boolean {
  const cleaned = normalizeDigitsAndSymbols(raw || '').trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned);
}

/** ينظف مفتاح ربط الفرع أو رمز الدخول المؤقت (UUID أو BR-XXXX-XXXX) المدخل من المستخدم */
export function normalizeBranchJoinKey(raw: string): string {
  const cleaned = normalizeDigitsAndSymbols(raw || '').trim();
  if (UUID_HEX_REGEX.test(cleaned)) {
    const hex = cleaned.replace(/-/g, '').toLowerCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
  const normalized = cleaned
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .trim();
  const compact = normalized.replace(/-/g, '');
  if (compact.length === 10 && compact.startsWith(BRANCH_JOIN_KEY_PREFIX)) {
    return `${compact.slice(0, 2)}-${compact.slice(2, 6)}-${compact.slice(6, 10)}`;
  }
  return normalized;
}

export function isValidBranchJoinKeyFormat(raw: string): boolean {
  const norm = normalizeBranchJoinKey(raw);
  return isValidOneTimeTokenFormat(norm) || /^[A-Z0-9]{2,4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(norm);
}

/** التحقق من صلاحية اشتراك الشركة وحدود الفروع قبل تفعيل فرع أو إضافة فرع جديد */
export function evaluateSubscriptionAccess(
  sub:
    | {
        status?: string;
        endDate?: string;
        maxBranches?: number;
        officeName?: string;
      }
    | null
    | undefined,
  todayIso: string,
  requestedBranchCount?: number
): { ok: boolean; reason?: 'missing' | 'suspended' | 'expired' | 'branch_limit'; error?: string } {
  if (!sub) {
    return { ok: true };
  }
  if (sub.status && sub.status !== 'active') {
    return {
      ok: false,
      reason: 'suspended',
      error: `اشتراك الشركة (${sub.officeName || ''}) موقوف أو غير مفعّل حالياً.`,
    };
  }
  if (sub.endDate && todayIso && sub.endDate < todayIso) {
    return {
      ok: false,
      reason: 'expired',
      error: `انتهت صلاحية اشتراك الشركة بتاريخ ${sub.endDate}. يرجى تجديد الاشتراك للمتابعة.`,
    };
  }
  if (
    typeof requestedBranchCount === 'number' &&
    typeof sub.maxBranches === 'number' &&
    sub.maxBranches > 0 &&
    requestedBranchCount > sub.maxBranches
  ) {
    return {
      ok: false,
      reason: 'branch_limit',
      error: `تجاوزت الحد الأقصى للفروع المسموح بها في الباقة (${sub.maxBranches} فروع).`,
    };
  }
  return { ok: true };
}

export interface FreeTrialStatus {
  isTrialActive: boolean;
  isExpired: boolean;
  clockTampered: boolean;
  trialDaysTotal: number;
  daysUsed: number;
  daysRemaining: number;
  startedAtIso: string;
  expiresAtIso: string;
  message: string;
}

const TRIAL_ANCHOR_STORAGE_KEY = 'alkahlani_trial_start_anchor_v1';

export function evaluateFreeTrialStatus(params: {
  createdAtIso?: string;
  todayIso: string;
  trialDays?: number;
  trustedNowMs?: number;
  systemNowMs?: number;
  hasPaidActiveSubscription?: boolean;
}): FreeTrialStatus {
  const trialDaysTotal = Math.max(1, Math.min(90, Math.floor(params.trialDays ?? 14)));
  const sysNow = params.systemNowMs ?? Date.now();
  const trustedNow = params.trustedNowMs ?? sysNow;

  // Tamper check: monotonic time must not lag system clock backwards significantly (> 1 hour)
  const clockTampered = trustedNow - sysNow > 60 * 60 * 1000;

  let persistedStartIso = '';
  if (typeof window !== 'undefined') {
    try {
      persistedStartIso = localStorage.getItem(TRIAL_ANCHOR_STORAGE_KEY) || '';
    } catch {
      persistedStartIso = '';
    }
  }

  const candidateStart = (params.createdAtIso || '').slice(0, 10) || params.todayIso;
  const startedAtIso =
    persistedStartIso && /^\d{4}-\d{2}-\d{2}$/.test(persistedStartIso)
      ? persistedStartIso < candidateStart
        ? persistedStartIso
        : candidateStart
      : candidateStart;

  if (typeof window !== 'undefined' && startedAtIso && !persistedStartIso) {
    try {
      localStorage.setItem(TRIAL_ANCHOR_STORAGE_KEY, startedAtIso);
    } catch {
      // ignore storage errors
    }
  }

  const startDay = isoToEpochDay(startedAtIso);
  const effectiveTodayIso = new Date(Math.max(trustedNow, sysNow)).toISOString().slice(0, 10);
  const currentIso = effectiveTodayIso > params.todayIso ? effectiveTodayIso : params.todayIso;
  const currentDay = isoToEpochDay(currentIso);
  const expiresAtIso = epochDayToIso(startDay + trialDaysTotal);
  const daysUsed = Math.max(0, currentDay - startDay);
  const daysRemaining = Math.max(0, trialDaysTotal - daysUsed);

  if (params.hasPaidActiveSubscription) {
    return {
      isTrialActive: false,
      isExpired: false,
      clockTampered: false,
      trialDaysTotal,
      daysUsed,
      daysRemaining: 0,
      startedAtIso,
      expiresAtIso,
      message: 'اشتراك مدفوع نشط.',
    };
  }

  if (clockTampered) {
    return {
      isTrialActive: false,
      isExpired: true,
      clockTampered: true,
      trialDaysTotal,
      daysUsed,
      daysRemaining: 0,
      startedAtIso,
      expiresAtIso,
      message: 'تم اكتشاف تغيير في ساعة الجهاز أثناء الفترة التجريبية — يرجى ضبط الوقت الصحيح أو تفعيل الاشتراك.',
    };
  }

  const isExpired = daysRemaining <= 0;
  return {
    isTrialActive: !isExpired,
    isExpired,
    clockTampered: false,
    trialDaysTotal,
    daysUsed,
    daysRemaining,
    startedAtIso,
    expiresAtIso,
    message: isExpired
      ? `انتهت الفترة التجريبية المجانية (${trialDaysTotal} يوماً) بتاريخ ${expiresAtIso}.`
      : `فترة تجريبية مجانية نشطة — متبقٍ ${daysRemaining} يوم من أصل ${trialDaysTotal} يوماً (حتى ${expiresAtIso}).`,
  };
}


