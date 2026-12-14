import 'dart:async';
import 'dart:convert';
import 'package:sqflite/sqflite.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:synchronized/synchronized.dart';
import 'connectivity_service.dart';
import 'database_service.dart';
import 'monotonic_clock.dart';

class SyncRunResult {
  final int pushedCount;
  final int pulledCount;
  final int deletedCount;
  final int remainingOutbox;
  final bool offline;

  const SyncRunResult({
    required this.pushedCount,
    required this.pulledCount,
    required this.deletedCount,
    required this.remainingOutbox,
    this.offline = false,
  });
}

/// محرك المزامنة التفاضلية العالمية (Push & Pull + Mutex synchronized + Auto Periodic Timer)
class SyncService {
  SyncService._();
  static final SyncService instance = SyncService._();

  final Lock _syncLock = Lock();
  Timer? _periodicTimer;

  Future<bool> isAutoSyncEnabled() async {
    final db = await DatabaseService.instance.database;
    final rows = await db.query(
      'sync_settings',
      where: 'key = ?',
      whereArgs: ['auto_sync_enabled'],
      limit: 1,
    );
    if (rows.isEmpty) return true;
    return rows.first['value'] == '1';
  }

  Future<void> setAutoSyncEnabled(bool enabled) async {
    final db = await DatabaseService.instance.database;
    await db.insert(
      'sync_settings',
      {'key': 'auto_sync_enabled', 'value': enabled ? '1' : '0'},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  void startAutoPeriodicSync({
    required String userId,
    Duration interval = const Duration(seconds: 60),
  }) {
    _periodicTimer?.cancel();
    _periodicTimer = Timer.periodic(interval, (_) async {
      if (await isAutoSyncEnabled()) {
        await syncAll(userId: userId);
      }
    });
  }

  void stopAutoPeriodicSync() {
    _periodicTimer?.cancel();
    _periodicTimer = null;
  }

  /// مزامنة شاملة محمية بـ synchronized Lock لمنع تداخل عمليتي مزامنة
  Future<SyncRunResult> syncAll({required String userId}) {
    return _syncLock.synchronized(() async {
      final online = await ConnectivityService.instance.hasRealInternetConnection();
      final db = await DatabaseService.instance.database;

      if (!online) {
        final pending = Sqflite.firstIntValue(
              await db.rawQuery("SELECT COUNT(*) FROM sync_outbox WHERE status != 'synced'"),
            ) ??
            0;
        return SyncRunResult(
          pushedCount: 0,
          pulledCount: 0,
          deletedCount: 0,
          remainingOutbox: pending,
          offline: true,
        );
      }

      final client = Supabase.instance.client;
      final syncEpochMs = await MonotonicClock.nowEpochMs();
      int pushed = 0;
      int deleted = 0;
      int pulled = 0;

      // 1) PUSH: إرسال السجلات من sync_outbox + sync_flag IN (0, 2)
      final outboxRows = await db.query(
        'sync_outbox',
        where: "status != 'synced'",
        orderBy: 'created_at ASC',
      );

      for (final ob in outboxRows) {
        final tableName = ob['table_name'] as String;
        final operation = ob['operation'] as String;
        final globalId = ob['global_id'] as String;
        try {
          final payload = jsonDecode(ob['payload_json'] as String) as Map<String, dynamic>;
          if (operation == 'DELETE') {
            await client.from(tableName).delete().eq('global_id', globalId).eq('user_id', userId);
            deleted++;
          } else {
            final supabaseRow = _toSupabaseRow(tableName, payload, userId, syncEpochMs);
            await client.from(tableName).upsert(supabaseRow, onConflict: 'global_id');
            await db.update(
              tableName,
              {'sync_flag': 1, 'last_sync_time': syncEpochMs},
              where: 'global_id = ?',
              whereArgs: [globalId],
            );
            pushed++;
          }

          await db.update(
            'sync_outbox',
            {'status': 'synced', 'last_error': null, 'updated_at': await MonotonicClock.nowIsoUtc()},
            where: 'id = ?',
            whereArgs: [ob['id']],
          );
        } catch (err) {
          final retries = (ob['retry_count'] as int? ?? 0) + 1;
          await db.update(
            'sync_outbox',
            {
              'status': 'failed',
              'retry_count': retries,
              'last_error': err.toString(),
              'updated_at': await MonotonicClock.nowIsoUtc(),
            },
            where: 'id = ?',
            whereArgs: [ob['id']],
          );
        }
      }

      // 2) PULL: سحب التحديثات الأحدث من آخر last_sync_time لكل جدول معزول بـ user_id
      for (final tableName in DatabaseService.syncableTables) {
        final lastPullMs = await _getWatermark(db, tableName);
        final lastIso = DateTime.fromMillisecondsSinceEpoch(lastPullMs, isUtc: true).toIso8601String();
        final List<dynamic> remoteRows = await client
            .from(tableName)
            .select()
            .eq('user_id', userId)
            .gt('updated_at', lastIso)
            .order('updated_at', ascending: true);

        for (final raw in remoteRows) {
          final remote = Map<String, dynamic>.from(raw as Map);
          if ((remote['sync_flag'] as int? ?? 0) == 2) {
            await db.delete(tableName, where: 'global_id = ?', whereArgs: [remote['global_id']]);
            pulled++;
            continue;
          }
          final localRow = _toLocalSqliteRow(tableName, remote, syncEpochMs);
          await db.insert(tableName, localRow, conflictAlgorithm: ConflictAlgorithm.replace);
          pulled++;
        }

        await _setWatermark(db, tableName, syncEpochMs);
      }

      await MonotonicClock.captureSnapshot(syncEpochMs);

      final remaining = Sqflite.firstIntValue(
            await db.rawQuery("SELECT COUNT(*) FROM sync_outbox WHERE status != 'synced'"),
          ) ??
          0;

      return SyncRunResult(
        pushedCount: pushed,
        pulledCount: pulled,
        deletedCount: deleted,
        remainingOutbox: remaining,
      );
    });
  }

  Map<String, dynamic> _toSupabaseRow(
    String tableName,
    Map<String, dynamic> row,
    String userId,
    int syncEpochMs,
  ) {
    final Map<String, dynamic> parsedPayload = row['payload_json'] is String
        ? (jsonDecode(row['payload_json'] as String) as Map<String, dynamic>)
        : Map<String, dynamic>.from(row);

    final base = <String, dynamic>{
      'id': row['id'],
      'global_id': row['global_id'],
      'user_id': userId,
      'branch_id': row['branch_id'] ?? '',
      'sync_flag': 1,
      'created_at': row['created_at'],
      'updated_at': row['updated_at'],
      'last_sync_time': syncEpochMs,
      'payload_json': parsedPayload,
    };

    switch (tableName) {
      case 'branches':
        return {
          ...base,
          'code': row['code'] ?? 'BR-01',
          'name': row['name'] ?? '',
          'address': row['address'] ?? '',
          'phone': row['phone'] ?? '',
          'is_main': (row['is_main'] == 1 || row['is_main'] == true),
        };
      case 'roles':
        final perms = row['permissions'] is String
            ? jsonDecode(row['permissions'] as String)
            : (row['permissions'] ?? <String, dynamic>{});
        return {
          ...base,
          'code': row['code'] ?? 'ROLE',
          'name': row['name'] ?? '',
          'base_role': row['base_role'] ?? 'trusted',
          'permissions': perms,
        };
      case 'employees':
        return {
          ...base,
          'role_id': row['role_id'] ?? '',
          'employee_number': row['employee_number'] ?? '',
          'full_name': row['full_name'] ?? '',
          'phone': row['phone'] ?? '',
          'password_hash': row['password_hash'] ?? '',
          'is_active': (row['is_active'] == 1 || row['is_active'] == true) ? 1 : 0,
        };
      case 'users':
        return {
          ...base,
          'username': row['username'] ?? row['full_name'] ?? '',
          'full_name': row['full_name'] ?? '',
          'employee_number': row['employee_number'],
          'country_code': row['country_code'] ?? '+967',
          'phone': row['phone'] ?? '',
          'email': row['email'],
          'password_hash': row['password_hash'] ?? '',
          'role': row['role'] ?? 'owner',
          'role_id': row['role_id'],
          'is_active': (row['is_active'] == 1 || row['is_active'] == true) ? 1 : 0,
        };
      default:
        return base;
    }
  }

  Map<String, dynamic> _toLocalSqliteRow(
    String tableName,
    Map<String, dynamic> remote,
    int syncEpochMs,
  ) {
    final payloadObj = remote['payload_json'];
    final payloadText = payloadObj is String ? payloadObj : jsonEncode(payloadObj ?? remote);
    final base = <String, dynamic>{
      'id': remote['id'] ?? remote['global_id'],
      'global_id': remote['global_id'],
      'sync_flag': 1,
      'created_at': remote['created_at'] ?? DateTime.now().toUtc().toIso8601String(),
      'updated_at': remote['updated_at'] ?? DateTime.now().toUtc().toIso8601String(),
      'last_sync_time': syncEpochMs,
      'user_id': remote['user_id'] ?? '',
      'branch_id': remote['branch_id'] ?? '',
      'payload_json': payloadText,
    };

    switch (tableName) {
      case 'branches':
        return {
          ...base,
          'code': remote['code'] ?? 'BR-01',
          'name': remote['name'] ?? '',
          'address': remote['address'] ?? '',
          'phone': remote['phone'] ?? '',
          'is_main': (remote['is_main'] == true || remote['is_main'] == 1) ? 1 : 0,
        };
      case 'roles':
        final permsText = remote['permissions'] is String
            ? remote['permissions']
            : jsonEncode(remote['permissions'] ?? <String, dynamic>{});
        return {
          ...base,
          'code': remote['code'] ?? 'ROLE',
          'name': remote['name'] ?? '',
          'base_role': remote['base_role'] ?? 'trusted',
          'permissions': permsText,
        };
      case 'employees':
        return {
          ...base,
          'role_id': remote['role_id'] ?? '',
          'employee_number': remote['employee_number'] ?? '',
          'full_name': remote['full_name'] ?? '',
          'phone': remote['phone'] ?? '',
          'password_hash': remote['password_hash'] ?? '',
          'is_active': (remote['is_active'] == true || remote['is_active'] == 1) ? 1 : 0,
        };
      case 'users':
        return {
          ...base,
          'username': remote['username'] ?? remote['full_name'] ?? '',
          'full_name': remote['full_name'] ?? '',
          'employee_number': remote['employee_number'],
          'country_code': remote['country_code'] ?? '+967',
          'phone': remote['phone'] ?? '',
          'email': remote['email'],
          'password_hash': remote['password_hash'] ?? '',
          'role': remote['role'] ?? 'owner',
          'role_id': remote['role_id'],
          'is_active': (remote['is_active'] == false || remote['is_active'] == 0) ? 0 : 1,
        };
      default:
        return base;
    }
  }

  /// إعادة وسم السجلات في فترة زمنية محددة للإصلاح (Push sync_flag=0 أو إرجاع last_sync_time للخلف)
  Future<int> repairRange({
    required String userId,
    required String tableName,
    required DateTime fromDate,
    required DateTime toDate,
    required bool pushMode,
  }) async {
    final db = await DatabaseService.instance.database;
    final tables = tableName == 'all' ? DatabaseService.syncableTables : [tableName];
    int affected = 0;

    if (pushMode) {
      final fromIso = fromDate.toUtc().toIso8601String();
      final toIso = toDate.add(const Duration(days: 1)).toUtc().toIso8601String();
      for (final tbl in tables) {
        final rows = await db.query(
          tbl,
          where: 'user_id = ? AND updated_at >= ? AND updated_at < ?',
          whereArgs: [userId, fromIso, toIso],
        );
        for (final r in rows) {
          await DatabaseService.instance.upsertWithOutbox(
            tableName: tbl,
            row: r,
            operation: 'UPDATE',
          );
          affected++;
        }
      }
    } else {
      final rewindMs = fromDate.toUtc().millisecondsSinceEpoch - 1000;
      for (final tbl in tables) {
        await _setWatermark(db, tbl, rewindMs < 0 ? 0 : rewindMs);
        affected++;
      }
    }
    return affected;
  }

  Future<int> _getWatermark(Database db, String tableName) async {
    final rows = await db.query(
      'sync_settings',
      where: 'key = ?',
      whereArgs: ['watermark_$tableName'],
      limit: 1,
    );
    if (rows.isEmpty) return 0;
    return int.tryParse(rows.first['value'] as String) ?? 0;
  }

  Future<void> _setWatermark(Database db, String tableName, int epochMs) async {
    await db.insert(
      'sync_settings',
      {'key': 'watermark_$tableName', 'value': '$epochMs'},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }
}
