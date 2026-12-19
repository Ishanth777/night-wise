import 'dart:math' as math;

import '../models/models.dart';
import 'geo.dart';

/// Projects good GPS fixes onto the route in travel order. Keeping progress
/// monotonic prevents GPS jitter from redrawing a road already travelled.
class NavigationProgress {
  NavigationProgress(this.coordinates, {required this.driving, this.allowInitialSnap = false}) {
    for (var i = 1; i < coordinates.length; i++) {
      _lengths.add(Geo.distanceM(coordinates[i - 1][1], coordinates[i - 1][0],
          coordinates[i][1], coordinates[i][0]));
    }
    totalM = _lengths.fold(0.0, (a, b) => a + b);
  }

  final List<List<double>> coordinates;
  final bool driving;
  final bool allowInitialSnap;
  final List<double> _lengths = [];
  late final double totalM;
  double travelledM = 0;
  double bearing = 0;
  double? accuracyM;
  LatLngPoint? position;
  bool offRoute = false;
  DateTime? _lastTimestamp;
  DateTime? _lastProgressTimestamp;
  DateTime? _firstTimestamp;
  int _segment = 0;
  double _fraction = 0;

  double get remainingM => math.max(0, totalM - travelledM);
  bool get arrived =>
      position != null &&
      !offRoute &&
      remainingM < 30 &&
      coordinates.isNotEmpty &&
      Geo.distanceM(position!.lat, position!.lng, coordinates.last[1],
              coordinates.last[0]) <
          40;

  /// Reject stale/inaccurate fixes. Never erase a route merely because a
  /// low-quality GPS position happens to be close to a later road crossing.
  bool update(
      {required LatLngPoint point,
      required double accuracy,
      required DateTime timestamp,
      required DateTime now,
      double? heading,
      double speed = 0}) {
    if (!point.lat.isFinite ||
        !point.lng.isFinite ||
        point.lat.abs() > 90 ||
        point.lng.abs() > 180 ||
        !accuracy.isFinite ||
        accuracy < 0 ||
        accuracy > 40 ||
        now.difference(timestamp).inSeconds > 15 ||
        timestamp.difference(now).inSeconds > 5 ||
        (_lastTimestamp != null && !timestamp.isAfter(_lastTimestamp!))) {
      return false;
    }
    final previous = position;
    final elapsed = _lastTimestamp == null
        ? 1.0
        : timestamp.difference(_lastTimestamp!).inMilliseconds / 1000;
    if (previous != null &&
        Geo.distanceM(previous.lat, previous.lng, point.lat, point.lng) >
            math.max(80, elapsed * (driving ? 65 : 5) + 30)) {
      return false;
    }
    _lastTimestamp = timestamp;
    _firstTimestamp ??= timestamp;
    accuracyM = accuracy;
    position = point;

    var bestDistance = double.infinity;
    var bestTravelled = travelledM;
    var bestSegment = _segment;
    var bestFraction = _fraction;
    var cumulative = 0.0;
    final seconds = timestamp
            .difference(_lastProgressTimestamp ?? _firstTimestamp!)
            .inMilliseconds /
        1000;
    final maxAdvance = math.max(100, seconds * (driving ? 65 : 5) + 35);
    for (var i = 0; i < _lengths.length; i++) {
      final length = _lengths[i];
      final start = coordinates[i];
      final end = coordinates[i + 1];
      final scale = math.cos(point.lat * math.pi / 180);
      final ax = (start[0] - point.lng) * scale;
      final ay = start[1] - point.lat;
      final dx = (end[0] - start[0]) * scale;
      final dy = end[1] - start[1];
      final squared = dx * dx + dy * dy;
      final fraction =
          (squared == 0 ? 0.0 : -(ax * dx + ay * dy) / squared).clamp(0.0, 1.0);
      final along = cumulative + length * fraction;
      final distance = math.sqrt(math.pow(ax + dx * fraction, 2) +
              math.pow(ay + dy * fraction, 2)) *
          Geo.earthRadiusM *
          math.pi /
          180;
      if (along >= travelledM - 20 &&
          ((allowInitialSnap && _lastProgressTimestamp == null) ||
              along <= travelledM + maxAdvance) &&
          distance < bestDistance) {
        bestDistance = distance;
        bestTravelled = along;
        bestSegment = i;
        bestFraction = fraction;
      }
      cumulative += length;
    }
    offRoute = bestDistance > 35;
    if (!offRoute && bestTravelled >= travelledM) {
      travelledM = bestTravelled;
      _segment = bestSegment;
      _fraction = bestFraction;
      _lastProgressTimestamp = timestamp;
      final a = coordinates[_segment];
      final b = coordinates[_segment + 1];
      position = LatLngPoint(
          a[1] + (b[1] - a[1]) * _fraction, a[0] + (b[0] - a[0]) * _fraction);
      bearing = Geo.bearingDeg(a[1], a[0], b[1], b[0]);
    }
    if (heading != null && heading.isFinite && heading >= 0 && speed > 1) {
      bearing = heading % 360;
    } else if (offRoute &&
        previous != null &&
        Geo.distanceM(previous.lat, previous.lng, point.lat, point.lng) > 4) {
      bearing =
          Geo.bearingDeg(previous.lat, previous.lng, point.lat, point.lng);
    }
    return true;
  }

  List<List<double>> get remainingCoordinates {
    if (coordinates.length < 2 || travelledM == 0) return coordinates;
    final a = coordinates[_segment];
    final b = coordinates[_segment + 1];
    return [
      [a[0] + (b[0] - a[0]) * _fraction, a[1] + (b[1] - a[1]) * _fraction],
      ...coordinates.skip(_segment + 1),
    ];
  }
}
