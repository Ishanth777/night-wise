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
  for (final r in routes) {
    if (r.summary.durationS < fastest.summary.durationS) fastest = r;
  }
  final eligible = routes.where((r) =>
      r.summary.assessmentAvailable && !r.summary.outsidePreferredDetour).toList();
  eligible.sort((a, b) => b.summary.safetyScore.compareTo(a.summary.safetyScore));
  final best = eligible.length >= 2 &&
      eligible[0].summary.safetyScore > eligible[1].summary.safetyScore
      ? eligible.first.routeId : null;
  return {
    for (final r in routes)
      r.routeId: RouteRole(
        isFastest: r.routeId == fastest.routeId,
        isSafest: r.routeId == best,
      ),
  };
}
