import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/utils/geo.dart';
import 'package:nightwise/core/utils/navigation_progress.dart';

void main() {
  final epoch = DateTime.utc(2026, 11, 29);
  const line = <List<double>>[
    [77.6, 12.97],
    [77.6, 12.971],
    [77.601, 12.971],
  ];

  bool fix(NavigationProgress nav, double lat, double lng, int seconds,
      {double accuracy = 5, double? heading, double speed = 0}) {
    final time = epoch.add(Duration(seconds: seconds));
    return nav.update(
        point: LatLngPoint(lat, lng),
        accuracy: accuracy,
        timestamp: time,
        now: time,
        heading: heading,
        speed: speed);
  }

  test('GPS moves the marker and removes only the travelled part', () {
    final nav = NavigationProgress(line, driving: false);
    fix(nav, 12.97, 77.6, 0);
    fix(nav, 12.9705, 77.6, 40);
    expect(nav.position!.lat, closeTo(12.9705, 0.000001));
    expect(nav.travelledM, closeTo(55.6, 1));
    expect(nav.remainingCoordinates.first[1], closeTo(12.9705, 0.000001));
    expect(nav.remainingCoordinates.last, line.last);
    expect(Geo.polylineLengthM(nav.remainingCoordinates),
        closeTo(nav.remainingM, 1));
    fix(nav, 12.971, 77.6005, 100);
    expect(nav.remainingCoordinates.length, 2);
    expect(nav.remainingCoordinates.first[0], closeTo(77.6005, 0.000001));
    expect(nav.bearing, closeTo(90, 1));
    expect(nav.arrived, isFalse);
    fix(nav, 12.971, 77.601, 140);
    expect(nav.arrived, isTrue);
    expect(nav.remainingM, closeTo(0, 1));
  });

  test('backward jitter cannot redraw the travelled route', () {
    final nav = NavigationProgress(line, driving: false);
    fix(nav, 12.9705, 77.6, 0);
    final travelled = nav.travelledM;
    fix(nav, 12.97045, 77.6, 1);
    expect(nav.travelledM, travelled);
    expect(nav.offRoute, isFalse);
  });

  test('offline resume can match a fix partway along the route', () {
    final nav = NavigationProgress(line, driving: false, allowInitialSnap: true);
    fix(nav, 12.971, 77.6005, 0);
    expect(nav.offRoute, isFalse);
    expect(nav.travelledM, greaterThan(150));
  });

  test('poor, stale, future and out-of-order GPS fixes cannot advance progress',
      () {
    final nav = NavigationProgress(line, driving: false);
    fix(nav, 12.97, 77.6, 0);
    expect(fix(nav, 12.9705, 77.6, 1, accuracy: 100), isFalse);
    expect(
        nav.update(
            point: const LatLngPoint(12.9705, 77.6),
            accuracy: 5,
            timestamp: epoch,
            now: epoch.add(const Duration(seconds: 30))),
        isFalse);
    expect(
        nav.update(
            point: const LatLngPoint(12.9705, 77.6),
            accuracy: 5,
            timestamp: epoch.add(const Duration(seconds: 30)),
            now: epoch),
        isFalse);
    expect(fix(nav, 12.9705, 77.6, 0), isFalse);
    expect(nav.travelledM, 0);
  });

  test('off-route GPS still moves marker but does not erase route', () {
    final nav = NavigationProgress(line, driving: false);
    fix(nav, 12.97, 77.6, 0);
    fix(nav, 12.97, 77.6006, 30);
    expect(nav.offRoute, isTrue);
    expect(nav.position!.lng, 77.6006);
    expect(nav.travelledM, 0);
    expect(nav.remainingCoordinates, line);
    expect(nav.arrived, isFalse);
    fix(nav, 12.9703, 77.6, 60);
    expect(nav.offRoute, isFalse);
    expect(nav.travelledM, greaterThan(30));
  });

  test('a distant GPS teleport is rejected', () {
    final nav = NavigationProgress(line, driving: false);
    fix(nav, 12.97, 77.6, 0);
    expect(fix(nav, 12.971, 77.601, 1), isFalse);
    expect(nav.travelledM, 0);
    expect(nav.arrived, isFalse);
  });

  test('destination near start of a loop must not mean arrival', () {
    final nav = NavigationProgress([
      [77.6, 12.97],
      [77.6, 12.98],
      [77.61, 12.98],
      [77.61, 12.97],
      [77.60001, 12.97],
    ], driving: false);
    fix(nav, 12.97, 77.60001, 0);
    expect(nav.travelledM, lessThan(2));
    expect(nav.remainingM, greaterThan(4000));
    expect(nav.arrived, isFalse);
  });

  test(
      'valid moving course rotates arrow, stationary unreliable heading does not',
      () {
    final nav = NavigationProgress(line, driving: true);
    fix(nav, 12.97, 77.6, 0, heading: 84, speed: 4);
    expect(nav.bearing, 84);
    fix(nav, 12.97001, 77.6, 1, heading: 180, speed: 0);
    expect(nav.bearing, closeTo(0, 1));
  });

  test('stationary fresh fixes keep tracking active without advancing route',
      () {
    final nav = NavigationProgress(line, driving: false);
    for (var second = 0; second < 40; second++) {
      expect(fix(nav, 12.97, 77.6, second), isTrue);
    }
    expect(nav.travelledM, 0);
    expect(nav.arrived, isFalse);
  });
}
