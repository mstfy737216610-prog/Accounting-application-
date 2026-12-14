import 'dart:convert';
import 'dart:io';
import 'package:sqflite/sqflite.dart';
import 'package:path/path.dart' as p;
import 'monotonic_clock.dart';

class DatabaseService {
  DatabaseService._();
  static final DatabaseService instance = DatabaseService._();

  static const String dbFileName = 'alkahlani_erp_offline.db';
  static const List<String> syncableTables = [
    'users',
    'branches',
    'employees',
    'roles',
    'invoices',
    'returns',
    'customers',
    'suppliers',
    'inventory_items',
    'product_ledger',
    'expenses',
    'cash_transfers',
    'stock_transfers',
    'daily_shift_closings',
    'transfer_reconciliations',
    'branch_approvals',
  ];

  Database? _db;

  Future<Database> get database async {
    if (_db != null && _db!.isOpen) return _db!;
    final dbDir = await getDatabasesPath();
    final fullPath = p.join(dbDir, dbFileName);
    _db = await openDatabase(
      fullPath,
      version: 2,
      onConfigure: (db) async {
        await db.execute('PRAGMA journal_mode=WAL;');
        await db.execute('PRAGMA foreign_keys=ON;');
      },
      onCreate: (db, version) async => _createSchema(db),
      onUpgrade: (db, oldVersion, newVersion) async {
        await _createSchema(db);
        const alters = [
          "ALTER TABLE users ADD COLUMN username TEXT NOT NULL DEFAULT ''",
          'ALTER TABLE users ADD COLUMN employee_number TEXT',
          'ALTER TABLE users ADD COLUMN role_id TEXT',
          'ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1',
          "ALTER TABLE users ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}'",
          "ALTER TABLE branches ADD COLUMN code TEXT NOT NULL DEFAULT 'BR-01'",
          "ALTER TABLE branches ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}'",
          "ALTER TABLE roles ADD COLUMN base_role TEXT NOT NULL DEFAULT 'trusted'",
          "ALTER TABLE roles ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}'",
          "ALTER TABLE employees ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}'",
        ];
        for (final sql in alters) {
          try {
            await db.execute(sql);
          } catch (_) {
            // Column already exists
          }
        }
      },
    );
    return _db!;
  }

  Future<void> _createSchema(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        global_id TEXT UNIQUE NOT NULL,
        sync_flag INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_sync_time INTEGER NOT NULL DEFAULT 0,
        user_id TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        full_name TEXT NOT NULL,
        employee_number TEXT,
        country_code TEXT NOT NULL DEFAULT '+967',
        phone TEXT UNIQUE NOT NULL,
        email TEXT,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'owner',
        role_id TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL DEFAULT '{}'
      );
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS branches (
        id TEXT PRIMARY KEY,
        global_id TEXT UNIQUE NOT NULL,
        sync_flag INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_sync_time INTEGER NOT NULL DEFAULT 0,
        user_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        code TEXT NOT NULL DEFAULT 'BR-01',
        name TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        is_main INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL DEFAULT '{}'
      );
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS roles (
        id TEXT PRIMARY KEY,
        global_id TEXT UNIQUE NOT NULL,
        sync_flag INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_sync_time INTEGER NOT NULL DEFAULT 0,
        user_id TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        base_role TEXT NOT NULL DEFAULT 'trusted',
        permissions TEXT NOT NULL DEFAULT '{}',
        payload_json TEXT NOT NULL DEFAULT '{}'
      );
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS employees (
        id TEXT PRIMARY KEY,
        global_id TEXT UNIQUE NOT NULL,
        sync_flag INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_sync_time INTEGER NOT NULL DEFAULT 0,
        user_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        employee_number TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL DEFAULT '{}'
      );
    ''');

    const genericJsonTables = [
      'invoices',
      'returns',
      'customers',
      'suppliers',
      'inventory_items',
      'product_ledger',
      'expenses',
      'cash_transfers',
      'stock_transfers',
      'daily_shift_closings',
      'transfer_reconciliations',
      'branch_approvals',
    ];

    for (final tbl in genericJsonTables) {
      await db.execute('''
        CREATE TABLE IF NOT EXISTS $tbl (
          id TEXT PRIMARY KEY,
          global_id TEXT UNIQUE NOT NULL,
          sync_flag INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          last_sync_time INTEGER NOT NULL DEFAULT 0,
          user_id TEXT NOT NULL,
          branch_id TEXT NOT NULL,
          payload_json TEXT NOT NULL DEFAULT '{}'
        );
      ''');
      await db.execute('CREATE INDEX IF NOT EXISTS idx_${tbl}_sync ON $tbl(sync_flag, updated_at);');
    }

    await db.execute('''
      CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY,
        global_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        record_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        user_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        status TEXT NOT NULL DEFAULT 'pending'
      );
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS sync_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS monotonic_sync_anchor (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        wall_clock_ms INTEGER NOT NULL,
        elapsed_realtime_ms INTEGER NOT NULL,
        boot_epoch INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );
    ''');
  }

  /// كتابة ذرّية مع إدراج عملية sync_outbox في نفس المعاملة لمنع فقدان البيانات
  Future<void> upsertWithOutbox({
    required String tableName,
    required Map<String, dynamic> row,
    required String operation,
  }) async {
    final db = await database;
    final nowIso = await MonotonicClock.nowIsoUtc();
    final safeRow = Map<String, dynamic>.from(row)
      ..putIfAbsent('created_at', () => nowIso)
      ..['updated_at'] = nowIso
      ..['sync_flag'] = operation == 'DELETE' ? 2 : 0;

    await db.transaction((txn) async {
      if (operation == 'DELETE') {
        await txn.update(
          tableName,
          {'sync_flag': 2, 'updated_at': nowIso},
          where: 'global_id = ?',
          whereArgs: [safeRow['global_id']],
        );
      } else {
        await txn.insert(
          tableName,
          safeRow,
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }

      await txn.insert(
        'sync_outbox',
        {
          'id': '${tableName}_${safeRow['global_id']}_${DateTime.now().microsecondsSinceEpoch}',
          'global_id': safeRow['global_id'],
          'table_name': tableName,
          'operation': operation,
          'record_id': safeRow['id'],
          'payload_json': jsonEncode(safeRow),
          'user_id': safeRow['user_id'] ?? '',
          'branch_id': safeRow['branch_id'] ?? '',
          'created_at': nowIso,
          'updated_at': nowIso,
          'retry_count': 0,
          'status': 'pending',
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });
  }

  Future<File> exportCompressedBackupDbGz(Directory targetDir) async {
    final db = await database;
    await db.rawQuery('PRAGMA wal_checkpoint(TRUNCATE);');
    final dbDir = await getDatabasesPath();
    final rawFile = File(p.join(dbDir, dbFileName));
    final rawBytes = await rawFile.readAsBytes();
    final compressed = gzip.encode(rawBytes);
    final stamp = DateTime.now().toIso8601String().replaceAll(':', '-').split('.').first;
    final outFile = File(p.join(targetDir.path, 'alkahlani_backup_$stamp.db.gz'));
    return outFile.writeAsBytes(compressed, flush: true);
  }
}
