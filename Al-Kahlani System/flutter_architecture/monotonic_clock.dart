import 'package:flutter/services.dart';

class MonotonicSyncAnchor {
  final int wallClockMs;
  final int elapsedRealtimeMs;
  final int bootEpoch;

  const MonotonicSyncAnchor({
    required this.wallClockMs,
    required this.elapsedRealtimeMs,
    required this.bootEpoch,
  });

  Map<String, dynamic> toMap() => {
        'id': 1,
        'wall_clock_ms': wallClockMs,
        'elapsed_realtime_ms': elapsedRealtimeMs,
        'boot_epoch': bootEpoch,
        'updated_at': DateTime.fromMillisecondsSinceEpoch(wallClockMs, isUtc: true).toIso8601String(),
      };

  factory MonotonicSyncAnchor.fromMap(Map<String, dynamic> map) {
    return MonotonicSyncAnchor(
      wallClockMs: (map['wall_clock_ms'] as num?)?.toInt() ?? DateTime.now().toUtc().millisecondsSinceEpoch,
      elapsedRealtimeMs: (map['elapsed_realtime_ms'] as num?)?.toInt() ?? 0,
      bootEpoch: (map['boot_epoch'] as num?)?.toInt() ?? 1,
    );
  }
}

/// قناة أندرويد الأصلية لقراءة SystemClock.elapsedRealtime() وحفظ لقطة المزامنة
/// لمنع تأثر الطوابع الزمنية بتغيير ساعة الهاتف يدوياً.
class MonotonicClock {
  static const MethodChannel _channel = MethodChannel('monotonicClock');
  static MonotonicSyncAnchor? _cachedAnchor;

  static Future<int> readElapsedRealtimeMs() async {
    try {
      final dynamic result = await _channel.invokeMethod<dynamic>('getElapsedRealtime');
      if (result is int && result >= 0) {
        return result;
      }
      if (result is num && result >= 0) {
        return result.toInt();
      }
    } catch (_) {
      // Fallback for non-Android hosts
    }
    return DateTime.now().toUtc().millisecondsSinceEpoch;
  }

  static Future<MonotonicSyncAnchor> captureSnapshot({
    MonotonicSyncAnchor? previous,
    int? serverEpochMs,
  }) async {
    final nowWallMs = serverEpochMs ?? DateTime.now().toUtc().millisecondsSinceEpoch;
    final elapsedMs = await readElapsedRealtimeMs();
    final rebooted = previous != null && elapsedMs < previous.elapsedRealtimeMs;
    final anchor = MonotonicSyncAnchor(
      wallClockMs: nowWallMs,
      elapsedRealtimeMs: elapsedMs,
      bootEpoch: previous == null ? 1 : (rebooted ? previous.bootEpoch + 1 : previous.bootEpoch),
    );
    _cachedAnchor = anchor;
    return anchor;
  }

  static Future<int> nowEpochMs({MonotonicSyncAnchor? previous}) async {
    final anchor = previous ?? _cachedAnchor;
    if (anchor == null) {
      final fresh = await captureSnapshot();
      return fresh.wallClockMs;
    }
    final elapsedNow = await readElapsedRealtimeMs();
    if (elapsedNow >= anchor.elapsedRealtimeMs) {
      final delta = elapsedNow - anchor.elapsedRealtimeMs;
      return anchor.wallClockMs + delta;
    }
    // Device rebooted: re-anchor cleanly at monotonic forward progression
    final reAnchored = await captureSnapshot(
      previous: anchor,
      serverEpochMs: anchor.wallClockMs + 1000,
    );
    return reAnchored.wallClockMs;
  }

  static Future<String> nowIsoUtc({MonotonicSyncAnchor? previous}) async {
    final ms = await nowEpochMs(previous: previous);
    return DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true).toIso8601String();
  }
}
