import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';

void main() {
  test('segment evidence preserves confidence and unknown assessment', () {
    final segment = SegmentScore.fromJson({
      'segId': 2,
      'startM': 200,
      'endM': 400,
      'score': 0,
      'confidence': 0.12,
      'assessmentAvailable': false,
      'indicators': {
        'lights': {
          'score': 0,
          'conf': 0.12,
          'status': 'unknown',
          'basis': 'no_light_data',
          'evidenceStatus': 'missing',
          'updatedAt': null,
        },
      },
    });
    expect(segment.assessmentAvailable, isFalse);
    expect(segment.indicators['lights']!.avgConfidence, 0.12);
    expect(segment.indicators['lights']!.details['evidenceStatus'], 'missing');
  });

  test('route keeps preference rank and score explanation separately', () {
    final route = RouteOption.fromJson({
      'routeId': 'rt_aaaaaaaaaaaaaaaaaaaa',
      'label': 'fastest',
      'summary': {
        'distanceM': 1000,
        'durationS': 600,
        'safetyScore': 43,
        'confidence': 0.4,
        'preferenceRank': 1,
        'assessmentAvailable': true,
      },
      'explanation': {'baseScore': 50, 'riskPenalty': 7},
    });
    expect(route.summary.preferenceRank, 1);
    expect(route.summary.safetyScore, 43);
    expect(route.explanation['riskPenalty'], 7);
  });
}
