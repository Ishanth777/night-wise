import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/utils/route_classification.dart';

RouteOption route(String id, int score, int seconds, {bool outside = false}) =>
    RouteOption(
      routeId: id, label: 'alternative', coordinates: const [],
      indicators: const {}, segments: const [], warnings: const [],
      streetlightProvenance: '', dataNotes: '',
      summary: RouteSummary(distanceM: 1000, durationS: seconds,
        safetyScore: score, confidence: .24, safetyGrade: 'moderate',
        tradeOff: '', rankingDistinguishable: false,
        outsidePreferredDetour: outside),
    );

void main() {
  test('marks highest displayed estimate even outside the detour limit', () {
    final roles = classifyRoutes([route('fast', 53, 60), route('higher', 63, 90),
      route('long', 90, 180, outside: true)]);
    expect(roles['fast']!.isFastest, true);
    expect(roles['higher']!.isSafest, false);
    expect(roles['long']!.isSafest, true);
  });
  test('highlights a higher scoring detour over the fastest route', () {
    final roles = classifyRoutes([route('fast', 62, 3540), route('long', 67, 5040, outside: true)]);
    expect(roles['fast']!.isFastest, true);
    expect(roles['long']!.isSafest, true);
  });
  test('does not declare a winner for tied scores', () {
    final roles = classifyRoutes([route('a', 63, 60), route('b', 63, 90)]);
    expect(roles.values.any((r) => r.isSafest), false);
  });
}
