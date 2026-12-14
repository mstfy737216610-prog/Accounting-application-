import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';
import 'database_service.dart';

class BranchPermissionsScreen extends StatefulWidget {
  final String userId;
  final String branchId;

  const BranchPermissionsScreen({
    super.key,
    required this.userId,
    required this.branchId,
  });

  @override
  State<BranchPermissionsScreen> createState() => _BranchPermissionsScreenState();
}

class _BranchPermissionsScreenState extends State<BranchPermissionsScreen> {
  static const Uuid _uuid = Uuid();
  final _nameCtrl = TextEditingController();
  final _codeCtrl = TextEditingController();
  List<Map<String, dynamic>> _roles = [];

  final Map<String, bool> _permissions = {
    'read': true,
    'write': true,
    'invoices': true,
    'returns': false,
    'inventory': false,
    'reports': false,
    'transfers': false,
    'expenses': false,
  };

  @override
  void initState() {
    super.initState();
    _loadRoles();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadRoles() async {
    final db = await DatabaseService.instance.database;
    final rows = await db.query(
      'roles',
      where: 'user_id = ? AND sync_flag != 2',
      whereArgs: [widget.userId],
    );
    if (mounted) {
      setState(() => _roles = rows);
    }
  }

  Future<void> _saveRole() async {
    if (_nameCtrl.text.trim().isEmpty || _codeCtrl.text.trim().isEmpty) return;
    final roleId = 'role_${_uuid.v4().substring(0, 8)}';
    await DatabaseService.instance.upsertWithOutbox(
      tableName: 'roles',
      operation: 'INSERT',
      row: {
        'id': roleId,
        'global_id': _uuid.v4(),
        'user_id': widget.userId,
        'branch_id': widget.branchId,
        'code': _codeCtrl.text.trim().toUpperCase(),
        'name': _nameCtrl.text.trim(),
        'permissions': jsonEncode(_permissions),
      },
    );
    _nameCtrl.clear();
    _codeCtrl.clear();
    await _loadRoles();
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('إدارة الأدوار وصلاحيات الفروع (JSON)')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(labelText: 'اسم الدور الوظيفي', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _codeCtrl,
              decoration: const InputDecoration(labelText: 'رمز الدور (مثال: CASHIER)', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 10),
            ..._permissions.entries.map(
              (entry) => CheckboxListTile(
                title: Text(entry.key),
                value: entry.value,
                onChanged: (v) => setState(() => _permissions[entry.key] = v ?? false),
              ),
            ),
            FilledButton(
              onPressed: _saveRole,
              child: const Text('حفظ الدور وإدراجه في sync_outbox'),
            ),
            const Divider(height: 28),
            ..._roles.map((r) {
              return Card(
                child: ListTile(
                  title: Text('${r['code']} · ${r['name']}'),
                  subtitle: Text(r['permissions'] as String? ?? '{}'),
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}
