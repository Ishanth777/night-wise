import 'package:flutter/material.dart';

import '../models/models.dart';
import '../theme/theme.dart';

/// Deterministic route classification derived strictly from travel time and
/// backend safety score — never from selection state or hardcoded ranks.
class RouteRole {
  const RouteRole({
    required this.isFastest,
    required this.isSafest,
  });

  final bool isFastest;
  final bool isSafest;

  bool get isOther => !isFastest && !isSafest;

  /// Polyline color:
  /// - Safest: #C6F36A
  /// - Fastest (when distinct from safest): #FF4545
  /// - Other: #858585
  Color get polylineColor {
    if (isSafest) return NwColors.safest;
    if (isFastest) return NwColors.fastest;
    return NwColors.routeAlt;
  }

  String get polylineHex {
    if (isSafest) return '#C6F36A';
    if (isFastest) return '#FF4545';
    return '#858585';
  }

  Color get indicatorColor {
    if (isSafest) return NwColors.safest;
    if (isFastest) return NwColors.fastest;
    return NwColors.routeInactive;
  }
}

Map<String, RouteRole> classifyRoutes(List<RouteOption> routes) {
  if (routes.isEmpty) return const {};

  RouteOption fastest = routes.first;
  RouteOption safest = routes.first;

  for (final r in routes) {
    if (r.summary.durationS < fastest.summary.durationS ||
        (r.summary.durationS == fastest.summary.durationS &&
            r.label == 'fastest')) {
      fastest = r;
    }
    if (r.summary.safetyScore > safest.summary.safetyScore ||
        (r.summary.safetyScore == safest.summary.safetyScore &&
            r.label == 'safest')) {
      safest = r;
    }
  }

  return {
    for (final r in routes)
      r.routeId: RouteRole(
        isFastest: r.routeId == fastest.routeId,
        isSafest: r.routeId == safest.routeId && r.summary.assessmentAvailable && r.summary.rankingDistinguishable != false,
      ),
  };
}
