import 'dart:async';
import 'dart:io';
import 'package:connectivity_plus/connectivity_plus.dart';

/// خدمة مراقبة الاتصال الحقيقي بالإنترنت وتشغيل المزامنة تلقائياً فور عودة الشبكة.
class ConnectivityService {
  ConnectivityService._();
  static final ConnectivityService instance = ConnectivityService._();

  final Connectivity _connectivity = Connectivity();
  final StreamController<bool> _onlineController = StreamController<bool>.broadcast();
  StreamSubscription<List<ConnectivityResult>>? _subscription;
  bool _lastReachable = false;

  Stream<bool> get onReachabilityChanged => _onlineController.stream;
  bool get isCurrentlyReachable => _lastReachable;

  Future<bool> hasRealInternetConnection({String? hostToProbe}) async {
    try {
      final results = await _connectivity.checkConnectivity();
      if (results.every((r) => r == ConnectivityResult.none)) {
        _updateStatus(false);
        return false;
      }
      final probeHost = hostToProbe ?? 'supabase.co';
      final lookup = await InternetAddress.lookup(probeHost).timeout(const Duration(seconds: 4));
      final ok = lookup.isNotEmpty && lookup.first.rawAddress.isNotEmpty;
      _updateStatus(ok);
      return ok;
    } catch (_) {
      _updateStatus(false);
      return false;
    }
  }

  void startMonitoring({
    required Future<void> Function() onBackOnline,
    String? hostToProbe,
  }) {
    _subscription?.cancel();
    _subscription = _connectivity.onConnectivityChanged.listen((_) async {
      final wasOnline = _lastReachable;
      final nowOnline = await hasRealInternetConnection(hostToProbe: hostToProbe);
      if (!wasOnline && nowOnline) {
        await onBackOnline();
      }
    });
  }

  void _updateStatus(bool next) {
    if (_lastReachable != next) {
      _lastReachable = next;
      if (!_onlineController.isClosed) {
        _onlineController.add(next);
      }
    }
  }

  void dispose() {
    _subscription?.cancel();
    _onlineController.close();
  }
}
