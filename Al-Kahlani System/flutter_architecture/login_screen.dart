import 'package:flutter/material.dart';
import 'auth_service.dart';
import 'register_screen.dart';

class LoginScreen extends StatefulWidget {
  final void Function(AuthenticatedSession session) onAuthenticated;

  const LoginScreen({super.key, required this.onAuthenticated});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  bool _employeeMode = false;
  final _identifierCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _identifierCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final session = _employeeMode
          ? await AuthService.instance.loginEmployee(
              employeeNumberOrPhone: _identifierCtrl.text,
              password: _passwordCtrl.text,
            )
          : await AuthService.instance.loginOwner(
              emailOrPhone: _identifierCtrl.text,
              password: _passwordCtrl.text,
            );
      widget.onAuthenticated(session);
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        body: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'تسجيل الدخول — نظام الفروع والمبيعات',
                        style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 16),
                      SegmentedButton<bool>(
                        segments: const [
                          ButtonSegment(value: false, label: Text('دخول المالك')),
                          ButtonSegment(value: true, label: Text('دخول الموظف / الفرع')),
                        ],
                        selected: {_employeeMode},
                        onSelectionChanged: (v) => setState(() {
                          _employeeMode = v.first;
                          _error = null;
                        }),
                      ),
                      const SizedBox(height: 16),
                      TextField(
                        controller: _identifierCtrl,
                        decoration: InputDecoration(
                          labelText: _employeeMode
                              ? 'رقم الموظف (employee_number) أو رقم الهاتف'
                              : 'البريد الإلكتروني أو رقم الهاتف',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _passwordCtrl,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'كلمة المرور',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(_error!, style: const TextStyle(color: Colors.red)),
                      ],
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: _loading ? null : _submit,
                        child: _loading
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : Text(_employeeMode ? 'دخول الموظف للفرع' : 'دخول المالك ومزامنة الفروع'),
                      ),
                      const SizedBox(height: 10),
                      TextButton(
                        onPressed: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => RegisterScreen(
                                onRegistered: widget.onAuthenticated,
                              ),
                            ),
                          );
                        },
                        child: const Text('تسجيل حساب مالك متجر جديد'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
