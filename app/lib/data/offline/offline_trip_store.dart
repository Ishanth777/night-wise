import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/models/models.dart';
import '../../core/models/navigation_args.dart';

/// One explicitly saved trip per account. Never saves a GPS trace or scores.
class OfflineTripStore {
  const OfflineTripStore([this.storage = const FlutterSecureStorage()]);
  final FlutterSecureStorage storage;
  String _key(String user) => 'nightwise.offline.v1.$user';

  Future<void> save(String user, NavigationArgs trip) async {
    if (trip.route.coordinates.length < 2) {
      throw StateError('Route geometry is unavailable.');
    }
    final route = trip.route;
    await storage.write(key: _key(user), value: jsonEncode({
      'savedAt': DateTime.now().toUtc().toIso8601String(),
      'mode': trip.mode,
      'origin': trip.origin.toJson(),
      'destination': trip.destination.toJson(),
      'route': {
        'routeId': route.routeId,
        'label': route.label,
        'geometry': {'coordinates': route.coordinates},
        'summary': {
          'distanceM': route.summary.distanceM,
          'durationS': route.summary.durationS,
          'assessmentAvailable': false,
        },
        'maneuvers': [
          for (final m in route.maneuvers)
            {'shapeIndex': m.shapeIndex, 'instruction': m.instruction}
        ],
        'dataHealth': {'notes': 'Offline snapshot. Conditions may have changed.'},
        'warnings': ['Offline snapshot. Conditions may have changed.'],
      },
    }));
  }

  Future<NavigationArgs?> load(String user) async {
    final raw = await storage.read(key: _key(user));
    if (raw == null) return null;
    try {
      final data = jsonDecode(raw) as Map<String, dynamic>;
      final saved = DateTime.parse(data['savedAt'] as String);
      final age = DateTime.now().difference(saved);
      if (age.isNegative || age > const Duration(hours: 24)) {
        await delete(user);
        return null;
      }
      final route = RouteOption.fromJson((data['route'] as Map).cast<String, dynamic>());
      if (route.coordinates.length < 2) throw const FormatException('Invalid route');
      return NavigationArgs(
        route: route,
        origin: LatLngPoint.fromJson((data['origin'] as Map).cast<String, dynamic>()),
        destination: LatLngPoint.fromJson((data['destination'] as Map).cast<String, dynamic>()),
        mode: data['mode'] as String,
        offline: true,
      );
    } catch (_) {
      await delete(user);
      return null;
    }
  }

  Future<void> delete(String user) => storage.delete(key: _key(user));
}
