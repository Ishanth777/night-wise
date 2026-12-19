import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../models/models.dart';

/// Explicit opt-in. Only the latest accepted GPS fix is sent while sharing.
class JourneySharing extends ChangeNotifier {
  JourneySharing(this.api);
  final ApiClient api;
  String? id;
  DateTime? expires, nextCheckin;
  DateTime? _lastSent;
  bool busy = false;
  String? get link => _link;
  String? _link;
  bool get active =>
      id != null && expires != null && DateTime.now().isBefore(expires!);
  bool get overdue =>
      active && nextCheckin != null && DateTime.now().isAfter(nextCheckin!);

  Future<void> start(LatLngPoint point,
      {int minutes = 60, int checkinMinutes = 15, String? contactEmail}) async {
    final data = await api.post('/shares', data: {
      'point': point.toJson(),
      'minutes': minutes,
      'checkinMinutes': checkinMinutes,
      if (contactEmail != null) 'contactEmail': contactEmail
    }) as Map;
    id = data['id'] as String;
    expires = DateTime.parse(data['expires_at'] as String);
    nextCheckin = DateTime.parse(data['next_checkin_at'] as String);
    final base = Uri.parse(AppConfig.apiBaseUrl);
    _link = base
        .replace(
            path: '/share/', query: null, fragment: data['token'] as String)
        .toString();
    _lastSent = DateTime.now();
    notifyListeners();
  }

  Future<void> update(LatLngPoint point, {bool checkin = false}) async {
    if (!active || busy) return;
    if (!checkin &&
        _lastSent != null &&
        DateTime.now().difference(_lastSent!).inSeconds < 30) return;
    busy = true;
    try {
      final data = await api.patch('/shares/$id',
          data: {'point': point.toJson(), 'checkin': checkin}) as Map;
      nextCheckin = DateTime.parse(data['next_checkin_at'] as String);
      _lastSent = DateTime.now();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> copyLink() async {
    if (_link != null && active)
      await Clipboard.setData(ClipboardData(text: _link!));
  }

  Future<void> stop() async {
    final previous = id;
    if (previous != null) await api.delete('/shares/$previous');
    id = null;
    _link = null;
    expires = null;
    nextCheckin = null;
    notifyListeners();
  }
}
