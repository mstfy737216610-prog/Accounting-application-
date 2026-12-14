import 'package:flutter/material.dart';
import 'database_service.dart';
import 'sync_service.dart';

class SyncRepairScreen extends StatefulWidget {
  final String userId;

  const SyncRepairScreen({super.key, required this.userId});

  @override
  State<SyncRepairScreen> createState() => _SyncRepairScreenState();
}

class _SyncRepairScreenState extends State<SyncRepairScreen> {
  String _selectedTable = 'all';
  DateTime _fromDate = DateTime.now().subtract(const Duration(days: 7));
  DateTime _toDate = DateTime.now();
  String _statusMessage = '';
  bool _busy = false;

  Future<void> _runRepair({required bool pushMode}) async {
    setState(() {
      _busy = true;
      _statusMessage = '';
    });
    try {
      final count = await SyncService.instance.repairRange(
        userId: widget.userId,
        tableName: _selectedTable,
        fromDate: _fromDate,
        toDate: _toDate,
        pushMode: pushMode,
      );
      final syncRes = await SyncService.instance.syncAll(userId: widget.userId);
      setState(() {
        _statusMessage =
            'تمت معالجة $count سجل/جدول — Push: ${syncRes.pushedCount}, Pull: ${syncRes.pulledCount}, المتبقي: ${syncRes.remainingOutbox}';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tableChoices = ['all', ...DatabaseService.syncableTables];
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('شاشة إصلاح المزامنة (SyncRepairScreen)')),
        body: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              DropdownButtonFormField<String>(
                value: _selectedTable,
                decoration: const InputDecoration(labelText: 'الجدول المستهدف', border: OutlineInputBorder()),
                items: tableChoices.map((t) => DropdownMenuItem(value: t, child: Text(t))).toList(),
                onChanged: (v) => setState(() => _selectedTable = v ?? 'all'),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: _fromDate,
                          firstDate: DateTime(2020),
                          lastDate: DateTime(2035),
                        );
                        if (picked != null) setState(() => _fromDate = picked);
                      },
                      child: Text('من: ${_fromDate.toIso8601String().split('T').first}'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: _toDate,
                          firstDate: DateTime(2020),
                          lastDate: DateTime(2035),
                        );
                        if (picked != null) setState(() => _toDate = picked);
                      },
                      child: Text('إلى: ${_toDate.toIso8601String().split('T').first}'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _busy ? null : () => _runRepair(pushMode: true),
                child: const Text('إصلاح الرفع (Push: إعادة وسم sync_flag = 0)'),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: _busy ? null : () => _runRepair(pushMode: false),
                child: const Text('إصلاح السحب (Pull: إرجاع last_sync_time للوراء)'),
              ),
              if (_statusMessage.isNotEmpty) ...[
                const SizedBox(height: 16),
                Text(_statusMessage, style: const TextStyle(fontWeight: FontWeight.bold)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
