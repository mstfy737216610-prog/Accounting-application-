import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';
import 'database_service.dart';
import 'monotonic_clock.dart';
import 'sync_service.dart';

class AuthenticatedSession {
  final String userId;
  final String branchId;
  final String? roleId;
  final String displayName;
  final bool isEmployee;
  final Map<String, bool> permissions;

  const AuthenticatedSession({
    required this.userId,
    required this.branchId,
    required this.displayName,
    required this.isEmployee,
    required this.permissions,
    this.roleId,
  });
}

class AuthService {
  AuthService._();
  static final AuthService instance = AuthService._();
  static const Uuid _uuid = Uuid();

  String _hashPassword(String raw) => sha256.convert(utf8.encode(raw)).toString();

  /// تسجيل حساب المالك الرئيسي في Supabase Auth + SQLite + ربط الفرع الرئيسي والأدوار الافتراضية
  Future<AuthenticatedSession> registerOwner({
    required String fullName,
    required String countryCode,
    required String phone,
    required String email,
    required String password,
    required String storeName,
  }) async {
    final cleanPhone = phone.trim();
    final cleanEmail = email.trim().toLowerCase();
    final db = await DatabaseService.instance.database;

    final dupPhone = await db.query('users', where: 'phone = ?', whereArgs: [cleanPhone], limit: 1);
    if (dupPhone.isNotEmpty) {
      throw Exception('رقم الهاتف مسجّل مسبقاً.');
    }

    String ownerUserId = _uuid.v4();
    try {
      final resp = await Supabase.instance.client.auth.signUp(
        email: cleanEmail,
        password: password,
        data: {
          'full_name': fullName.trim(),
          'phone': '${countryCode.trim()}$cleanPhone',
        },
      );
      if (resp.user != null) {
        ownerUserId = resp.user!.id;
      }
    } catch (_) {
      // Offline-first fallback: proceeds immediately with local UUID & outbox sync
    }

    final nowIso = await MonotonicClock.nowIsoUtc();
    final mainBranchId = 'br_main_${_uuid.v4().substring(0, 8)}';
    final adminRoleId = 'role_admin_${_uuid.v4().substring(0, 8)}';
    final fullPerms = <String, bool>{
      'read': true,
      'write': true,
      'invoices': true,
      'returns': true,
      'inventory': true,
      'reports': true,
      'transfers': true,
      'expenses': true,
      'admin': true,
      'sync': true,
    };

    await DatabaseService.instance.upsertWithOutbox(
      tableName: 'branches',
      operation: 'INSERT',
      row: {
        'id': mainBranchId,
        'global_id': _uuid.v4(),
        'user_id': ownerUserId,
        'branch_id': mainBranchId,
        'code': 'BR-01',
        'name': storeName.trim().isNotEmpty ? storeName.trim() : 'الفرع الرئيسي',
        'address': '',
        'phone': '${countryCode.trim()}$cleanPhone',
        'is_main': 1,
        'created_at': nowIso,
      },
    );

    await DatabaseService.instance.upsertWithOutbox(
      tableName: 'roles',
      operation: 'INSERT',
      row: {
        'id': adminRoleId,
        'global_id': _uuid.v4(),
        'user_id': ownerUserId,
        'branch_id': mainBranchId,
        'code': 'OWNER',
        'name': 'مالك المتجر',
        'base_role': 'admin',
        'permissions': jsonEncode(fullPerms),
        'created_at': nowIso,
      },
    );

    await DatabaseService.instance.upsertWithOutbox(
      tableName: 'users',
      operation: 'INSERT',
      row: {
        'id': ownerUserId,
        'global_id': ownerUserId,
        'user_id': ownerUserId,
        'branch_id': mainBranchId,
        'username': fullName.trim(),
        'full_name': fullName.trim(),
        'employee_number': 'OWN-001',
        'country_code': countryCode.trim(),
        'phone': cleanPhone,
        'email': cleanEmail,
        'password_hash': _hashPassword(password),
        'role': 'owner',
        'role_id': adminRoleId,
        'is_active': 1,
        'created_at': nowIso,
      },
    );

    return AuthenticatedSession(
      userId: ownerUserId,
      branchId: mainBranchId,
      roleId: adminRoleId,
      displayName: fullName.trim(),
      isEmployee: false,
      permissions: fullPerms,
    );
  }

  /// تسجيل دخول المالك وتحميل الفروع والموظفين عبر المزامنة (يدعم الجهاز الجديد أو الأوفلاين)
  Future<AuthenticatedSession> loginOwner({
    required String emailOrPhone,
    required String password,
  }) async {
    final key = emailOrPhone.trim().toLowerCase();
    final hash = _hashPassword(password);
    final db = await DatabaseService.instance.database;

    String? supabaseUid;
    String? supabaseDisplayName;
    String? supabaseEmail;
    try {
      if (key.contains('@')) {
        final authResp = await Supabase.instance.client.auth.signInWithPassword(
          email: key,
          password: password,
        );
        if (authResp.user != null) {
          supabaseUid = authResp.user!.id;
          supabaseEmail = authResp.user!.email;
          supabaseDisplayName =
              (authResp.user!.userMetadata?['full_name'] as String?) ?? supabaseEmail;
          // على جهاز جديد: سحب بيانات المتجر والفروع والموظفين أولاً قبل التحقق المحلي
          await SyncService.instance.syncAll(userId: supabaseUid);
        }
      }
    } catch (_) {
      // Allow local offline verification when network is unavailable
    }

    var rows = await db.query(
      'users',
      where: '(lower(email) = ? OR phone = ?) AND (password_hash = ? OR user_id = ?)',
      whereArgs: [key, emailOrPhone.trim(), hash, supabaseUid ?? '__none__'],
      limit: 1,
    );

    if (rows.isEmpty && supabaseUid != null) {
      // مزامنة صف المالك المحلي بعد أول دخول على هاتف جديد
      final branchRows = await db.query('branches', where: 'user_id = ?', whereArgs: [supabaseUid], limit: 1);
      final defaultBranchId = branchRows.isNotEmpty ? branchRows.first['id'] as String : '';
      final nowIso = await MonotonicClock.nowIsoUtc();
      await db.insert(
        'users',
        {
          'id': supabaseUid,
          'global_id': supabaseUid,
          'sync_flag': 1,
          'created_at': nowIso,
          'updated_at': nowIso,
          'last_sync_time': await MonotonicClock.nowEpochMs(),
          'user_id': supabaseUid,
          'branch_id': defaultBranchId,
          'username': supabaseDisplayName ?? key,
          'full_name': supabaseDisplayName ?? key,
          'country_code': '+967',
          'phone': '',
          'email': supabaseEmail ?? key,
          'password_hash': hash,
          'role': 'owner',
          'is_active': 1,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
      rows = await db.query('users', where: 'user_id = ?', whereArgs: [supabaseUid], limit: 1);
    }

    if (rows.isEmpty) {
      throw Exception('بيانات دخول المالك غير صحيحة.');
    }

    final user = rows.first;
    final userId = user['user_id'] as String;
    final branchId = user['branch_id'] as String;
    if (supabaseUid == null) {
      await SyncService.instance.syncAll(userId: userId);
    }

    return AuthenticatedSession(
      userId: userId,
      branchId: branchId,
      roleId: user['role_id'] as String?,
      displayName: user['full_name'] as String,
      isEmployee: false,
      permissions: const {
        'read': true,
        'write': true,
        'invoices': true,
        'returns': true,
        'inventory': true,
        'reports': true,
        'transfers': true,
        'expenses': true,
        'admin': true,
        'sync': true,
      },
    );
  }

  /// تسجيل دخول الموظف / الكاشير برقم الموظف (employee_number) أو رقم الهاتف + كلمة المرور
  /// مع التحقق الصارم من is_active == 1 وربطه بالفرع والدور الوظيفي تلقائياً
  Future<AuthenticatedSession> loginEmployee({
    required String employeeNumberOrPhone,
    required String password,
  }) async {
    final key = employeeNumberOrPhone.trim();
    final hash = _hashPassword(password);
    final db = await DatabaseService.instance.database;

    final rows = await db.query(
      'employees',
      where: '(employee_number = ? OR phone = ?) AND password_hash = ?',
      whereArgs: [key, key, hash],
      limit: 1,
    );
    if (rows.isEmpty) {
      throw Exception('رقم الموظف / الهاتف أو كلمة المرور غير صحيحة.');
    }

    final emp = rows.first;
    if ((emp['is_active'] as int? ?? 0) != 1) {
      throw Exception('تم إيقاف حساب الموظف (is_active != 1). راجع إدارة الفرع.');
    }

    final roleId = emp['role_id'] as String;
    final roleRows = await db.query('roles', where: 'id = ?', whereArgs: [roleId], limit: 1);
    final Map<String, bool> permissions = {};
    if (roleRows.isNotEmpty) {
      final rawJson = roleRows.first['permissions'] as String? ?? '{}';
      final decoded = jsonDecode(rawJson) as Map<String, dynamic>;
      decoded.forEach((k, v) => permissions[k] = v == true);
    }

    return AuthenticatedSession(
      userId: emp['user_id'] as String,
      branchId: emp['branch_id'] as String,
      roleId: roleId,
      displayName: emp['full_name'] as String,
      isEmployee: true,
      permissions: permissions,
    );
  }
}
