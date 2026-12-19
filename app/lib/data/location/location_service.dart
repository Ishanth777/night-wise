import 'dart:async';

import 'package:geolocator/geolocator.dart';
import 'package:flutter/foundation.dart';

import '../../core/models/models.dart';

/// Geolocator wrapper (plan §12.3). Permission is only requested when the
/// user explicitly asks for their location; a soft "last known" probe never
/// prompts.
class LocationService {
  /// Fresh navigation fixes retain accuracy, course and speed. A cached
  /// position must never move the navigation puck or advance route progress.
  Stream<Position> navigationFixes() async* {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw StateError('Turn on Location in your phone settings.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      throw StateError('Allow precise location for NightWise in app settings.');
    }
    final settings = !kIsWeb && defaultTargetPlatform == TargetPlatform.android
        ? AndroidSettings(
            accuracy: LocationAccuracy.bestForNavigation,
            distanceFilter: 0,
            intervalDuration: const Duration(seconds: 1),
            foregroundNotificationConfig: const ForegroundNotificationConfig(
              notificationTitle: 'NightWise navigation',
              notificationText: 'Location is used while your trip is active.',
              enableWakeLock: true,
            ))
        : !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS
            ? AppleSettings(
                accuracy: LocationAccuracy.bestForNavigation,
                activityType: ActivityType.otherNavigation,
                allowBackgroundLocationUpdates: true,
                showBackgroundLocationIndicator: true,
                pauseLocationUpdatesAutomatically: false,
              )
            : const LocationSettings(
                accuracy: LocationAccuracy.bestForNavigation, distanceFilter: 0);
    yield* Geolocator.getPositionStream(locationSettings: settings);
  }

  Future<bool> openSettings() async =>
      await Geolocator.isLocationServiceEnabled()
          ? Geolocator.openAppSettings()
          : Geolocator.openLocationSettings();

  Future<LatLngPoint?> lastKnown() async {
    if (kIsWeb) return null;
    try {
      final pos = await Geolocator.getLastKnownPosition();
      if (pos == null) return null;
      return LatLngPoint(pos.latitude, pos.longitude);
    } catch (_) {
      return null;
    }
  }

  Future<LatLngPoint?> current({bool requestPermission = true}) async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied && requestPermission) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        return null;
      }
      try {
        final pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 10),
          ),
        );
        return LatLngPoint(pos.latitude, pos.longitude);
      } catch (_) {
        // Desktop browsers often fail or time out on high-accuracy GPS;
        // fall back to network/Wi-Fi accuracy before giving up.
        final pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.low,
            timeLimit: Duration(seconds: 10),
          ),
        );
        return LatLngPoint(pos.latitude, pos.longitude);
      }
    } catch (_) {
      return lastKnown();
    }
  }

  Stream<LatLngPoint> stream() {
    return Geolocator.getPositionStream(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 8,
      ),
    ).map((pos) => LatLngPoint(pos.latitude, pos.longitude));
  }
}
