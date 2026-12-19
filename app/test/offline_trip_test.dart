import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/models/navigation_args.dart';
import 'package:nightwise/core/services/voice_guidance.dart';
import 'package:nightwise/data/offline/offline_trip_store.dart';

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  test('offline trips are account scoped and omit safety evidence', () async {
    final route = RouteOption.fromJson({
      'routeId': 'test', 'label': 'safest',
      'geometry': {'coordinates': [[77.6, 12.9], [77.61, 12.91]]},
      'summary': {'distanceM': 1500, 'durationS': 600, 'safetyScore': 82},
      'maneuvers': [
        {'shapeIndex': 0, 'instruction': 'Start'},
        {'shapeIndex': 1, 'instruction': 'Arrive'}
      ],
    });
    const origin = LatLngPoint(12.9, 77.6);
    const destination = LatLngPoint(12.91, 77.61);
    final store = const OfflineTripStore();
    await store.save('one', NavigationArgs(route: route, origin: origin,
        destination: destination, mode: 'walk'));
    expect(await store.load('two'), isNull);
    final saved = (await store.load('one'))!;
    expect(saved.offline, isTrue);
    expect(saved.route.summary.assessmentAvailable, isFalse);
    expect(saved.route.maneuvers, hasLength(2));
    expect(VoiceGuidance().next(saved.route, 0)?.instruction, 'Start');
    await store.delete('one');
    expect(await store.load('one'), isNull);
  });
}
