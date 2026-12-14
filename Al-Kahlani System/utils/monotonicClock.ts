/**
 * ساعة رتيبة موثوقة (Monotonic Clock Snapshot Anchor)
 * تقرأ SystemClock.elapsedRealtime() عبر قناة الأندرويد الأصلية (monotonicClock)
 * وتستخدم performance.now() في بيئة الويب لحماية طوابع المزامنة من التلاعب بساعة الجهاز يدوياً.
 */

export interface MonotonicClockSnapshot {
  anchorEpochMs: number;
  anchorElapsedMs: number;
  lastTrustedEpochMs: number;
  source: 'android_elapsed_realtime' | 'web_performance_now';
}

const CLOCK_ANCHOR_KEY = 'alkahlani_monotonic_clock_anchor_v1';

export function readMonotonicElapsedMs(): {
  elapsedMs: number;
  source: MonotonicClockSnapshot['source'];
} {
  if (typeof window !== 'undefined') {
    const bridge = (
      window as unknown as {
        AlKahlaniAndroid?: { monotonicClock?: () => number };
      }
    ).AlKahlaniAndroid;
    if (bridge && typeof bridge.monotonicClock === 'function') {
      try {
        const val = Number(bridge.monotonicClock());
        if (Number.isFinite(val) && val >= 0) {
          return { elapsedMs: Math.floor(val), source: 'android_elapsed_realtime' };
        }
      } catch {
        // fallback below
      }
    }
  }

  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return { elapsedMs: Math.floor(performance.now()), source: 'web_performance_now' };
  }
  return { elapsedMs: 0, source: 'web_performance_now' };
}

export function loadClockSnapshot(): MonotonicClockSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CLOCK_ANCHOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MonotonicClockSnapshot>;
    if (
      typeof parsed.anchorEpochMs === 'number' &&
      typeof parsed.anchorElapsedMs === 'number' &&
      typeof parsed.lastTrustedEpochMs === 'number'
    ) {
      return {
        anchorEpochMs: parsed.anchorEpochMs,
        anchorElapsedMs: parsed.anchorElapsedMs,
        lastTrustedEpochMs: parsed.lastTrustedEpochMs,
        source: parsed.source || 'web_performance_now',
      };
    }
  } catch {
    // ignore storage parse failure
  }
  return null;
}

export function saveClockSnapshot(snap: MonotonicClockSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CLOCK_ANCHOR_KEY, JSON.stringify(snap));
  } catch {
    // ignore quota error
  }
}

export function captureClockAnchor(serverOrTrustedEpochMs?: number): MonotonicClockSnapshot {
  const { elapsedMs, source } = readMonotonicElapsedMs();
  const baseEpoch =
    typeof serverOrTrustedEpochMs === 'number' && Number.isFinite(serverOrTrustedEpochMs)
      ? serverOrTrustedEpochMs
      : Date.now();
  const existing = loadClockSnapshot();
  const safeEpoch = existing ? Math.max(baseEpoch, existing.lastTrustedEpochMs) : baseEpoch;
  const snap: MonotonicClockSnapshot = {
    anchorEpochMs: safeEpoch,
    anchorElapsedMs: elapsedMs,
    lastTrustedEpochMs: safeEpoch,
    source,
  };
  saveClockSnapshot(snap);
  return snap;
}

/**
 * احتساب الوقت الموثوق بالاعتماد على لقطة الساعة الرتيبة بحيث لا يرجع الطابع الزمني للوراء أبداً
 * حتى لو غيّر المستخدم تاريخ أو ساعة الهاتف يدوياً.
 */
export function getTrustedEpochMs(options?: {
  nowSystemMs?: number;
  elapsedNowMs?: number;
  source?: MonotonicClockSnapshot['source'];
}): number {
  const systemNow = options?.nowSystemMs ?? Date.now();
  const reading =
    options?.elapsedNowMs !== undefined
      ? {
          elapsedMs: Math.floor(options.elapsedNowMs),
          source: options.source || ('web_performance_now' as const),
        }
      : readMonotonicElapsedMs();

  const existing = loadClockSnapshot();
  if (!existing) {
    const initial: MonotonicClockSnapshot = {
      anchorEpochMs: systemNow,
      anchorElapsedMs: reading.elapsedMs,
      lastTrustedEpochMs: systemNow,
      source: reading.source,
    };
    saveClockSnapshot(initial);
    return systemNow;
  }

  // Same uptime session: monotonic delta = elapsedNow - anchorElapsedMs
  let candidate = existing.lastTrustedEpochMs;
  if (reading.source === existing.source && reading.elapsedMs >= existing.anchorElapsedMs) {
    const monoEpoch = existing.anchorEpochMs + (reading.elapsedMs - existing.anchorElapsedMs);
    candidate = Math.max(monoEpoch, existing.lastTrustedEpochMs);
  } else {
    // Device rebooted: rebase anchor without moving backwards past lastTrustedEpochMs
    candidate = Math.max(systemNow, existing.lastTrustedEpochMs + 1);
  }

  const nextSnap: MonotonicClockSnapshot = {
    anchorEpochMs:
      reading.elapsedMs >= existing.anchorElapsedMs && reading.source === existing.source
        ? existing.anchorEpochMs
        : candidate,
    anchorElapsedMs:
      reading.elapsedMs >= existing.anchorElapsedMs && reading.source === existing.source
        ? existing.anchorElapsedMs
        : reading.elapsedMs,
    lastTrustedEpochMs: candidate,
    source: reading.source,
  };
  saveClockSnapshot(nextSnap);
  return candidate;
}

export function getTrustedIsoTimestamp(): string {
  return new Date(getTrustedEpochMs()).toISOString();
}

export interface OfflineSyncHealthStatus {
  isMoreThan15Days: boolean;
  daysSinceLastSync: number | null;
  clockRolledBack: boolean;
  rollbackMinutes: number;
  level: 'ok' | 'warning' | 'critical';
  title: string | null;
  message: string | null;
}

const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;

export function evaluateOfflineSyncHealth(params: {
  lastOnlineSyncMs?: number | null;
  nowSystemMs?: number;
  clockSnapshot?: MonotonicClockSnapshot | null;
  trustedNowMs?: number;
}): OfflineSyncHealthStatus {
  const systemNow = params.nowSystemMs ?? Date.now();
  const snap = params.clockSnapshot !== undefined ? params.clockSnapshot : loadClockSnapshot();
  const trustedNow =
    params.trustedNowMs ?? (snap ? Math.max(systemNow, snap.lastTrustedEpochMs) : systemNow);

  const rollbackDeltaMs = snap ? snap.lastTrustedEpochMs - systemNow : 0;
  const clockRolledBack = rollbackDeltaMs > CLOCK_ROLLBACK_TOLERANCE_MS;
  const rollbackMinutes = clockRolledBack ? Math.round(rollbackDeltaMs / 60_000) : 0;

  const lastSync =
    typeof params.lastOnlineSyncMs === 'number' &&
    Number.isFinite(params.lastOnlineSyncMs) &&
    params.lastOnlineSyncMs > 0
      ? params.lastOnlineSyncMs
      : null;

  let isMoreThan15Days = false;
  let daysSinceLastSync: number | null = null;
  if (lastSync !== null) {
    const elapsedMs = Math.max(0, trustedNow - lastSync);
    daysSinceLastSync = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
    isMoreThan15Days = elapsedMs > FIFTEEN_DAYS_MS;
  }

  let level: OfflineSyncHealthStatus['level'] = 'ok';
  let title: string | null = null;
  let message: string | null = null;

  if (clockRolledBack) {
    level = 'critical';
    title = 'تنبيه أمان: رجوع ساعة الجهاز للخلف';
    message = `تم رصد رجوع ساعة الجهاز للخلف بمقدار ${rollbackMinutes} دقيقة — يعتمد النظام على الساعة الرتيبة الموثوقة لحماية طوابع المزامنة.`;
  } else if (isMoreThan15Days && daysSinceLastSync !== null) {
    level = 'warning';
    title = `انقطاع عن المزامنة السحابية منذ ${daysSinceLastSync} يوماً`;
    message = `مضى ${daysSinceLastSync} يوماً على آخر مزامنة سحابية (تجاوز حد 15 يوماً) — يُرجى الاتصال بالإنترنت لتحديث بيانات الفروع.`;
  }

  return {
    isMoreThan15Days,
    daysSinceLastSync,
    clockRolledBack,
    rollbackMinutes,
    level,
    title,
    message,
  };
}
