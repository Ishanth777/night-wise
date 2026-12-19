import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../models/models.dart';
import '../utils/geo.dart';

class VoiceGuidance {
  static const _channel = MethodChannel('app.nightwise/voice');
  int? _lastSpoken;
  RouteOption? _route;
  List<double> _distances = [];

  List<double> _measure(RouteOption route) {
    if (identical(_route, route)) return _distances;
    final distances = <double>[0];
    for (var i = 1; i < route.coordinates.length; i++) {
      final a = route.coordinates[i - 1], b = route.coordinates[i];
      distances.add(distances.last + Geo.distanceM(a[1], a[0], b[1], b[0]));
    }
    _route = route;
    return _distances = distances;
  }

  RouteManeuver? next(RouteOption route, double travelledM) {
    final distances = _measure(route);
    for (final m in route.maneuvers) {
      if (m.shapeIndex >= 0 && m.shapeIndex < distances.length &&
          distances[m.shapeIndex] >= travelledM - 10) return m;
    }
    return null;
  }

  Future<bool> update(RouteOption route, double travelledM) async {
    if (kIsWeb || route.coordinates.length < 2) return false;
    final distances = _measure(route);
    for (var i = 0; i < route.maneuvers.length; i++) {
      final m = route.maneuvers[i];
      if (m.shapeIndex < 0 || m.shapeIndex >= distances.length) continue;
      final delta = distances[m.shapeIndex] - travelledM;
      if (delta >= -15 && delta <= 45 && (_lastSpoken == null || i > _lastSpoken!)) {
        _lastSpoken = i;
        try {
          await _channel.invokeMethod<void>('speak', m.instruction);
          return true;
        } on MissingPluginException {
          return false;
        } on PlatformException {
          return false;
        }
      }
    }
    return false;
  }

  Future<void> stop() async {
    _lastSpoken = null;
    if (kIsWeb) return;
    try {
      await _channel.invokeMethod<void>('stop');
    } on MissingPluginException {
      // Voice is unavailable on this platform.
    } on PlatformException {
      // Navigation can continue without speech.
    }
  }
}
