import '../../core/api/api_client.dart';
import '../../core/errors/app_failure.dart';
import '../../core/models/models.dart';

/// A fully-specified recommendation query. Value equality lets Riverpod
/// deduplicate identical requests.
class RecommendationRequest {
  const RecommendationRequest({
    required this.origin,
    required this.destination,
    required this.mode,
    required this.departureTime,
    this.vehicleType,
    this.safetyVsTime = 0.8,
    this.priorities,
    this.avoidSteps = false,
  });

  final LatLngPoint origin;
  final LatLngPoint destination;
  final String mode;
  final String? vehicleType;
  final bool avoidSteps;
  final DateTime departureTime;
  final double safetyVsTime;
  final Map<String, double>? priorities;

  Map<String, dynamic> toJson() => {
        'origin': origin.toJson(),
        'destination': destination.toJson(),
        'mode': mode,
        if (mode == 'walk') 'avoidSteps': avoidSteps,
        if (mode == 'vehicle') 'vehicleType': vehicleType ?? 'car',
        'departureTime': isoWithOffset(departureTime),
        'userPrefs': {
          'safetyVsTime': safetyVsTime,
          if (priorities != null) 'priorities': priorities
        },
      };

  @override
  bool operator ==(Object other) =>
      other is RecommendationRequest &&
      other.origin.lat == origin.lat &&
      other.origin.lng == origin.lng &&
      other.destination.lat == destination.lat &&
      other.destination.lng == destination.lng &&
      other.mode == mode &&
      other.vehicleType == vehicleType &&
      other.avoidSteps == avoidSteps &&
      other.departureTime == departureTime &&
      other.safetyVsTime == safetyVsTime &&
      identical(other.priorities, priorities);

  @override
  int get hashCode => Object.hash(
        origin.lat,
        origin.lng,
        destination.lat,
        destination.lng,
        mode,
        vehicleType,
        avoidSteps,
        departureTime,
        safetyVsTime,
        priorities,
      );
}

/// ISO 8601 with an explicit numeric offset — the backend rejects naive
/// timestamps so that time-of-day scoring is unambiguous (plan FR-105).
String isoWithOffset(DateTime value) {
  final local = value.toLocal();
  final base = local.toIso8601String().split('.').first;
  final offset = local.timeZoneOffset;
  final sign = offset.isNegative ? '-' : '+';
  final hours = offset.inHours.abs().toString().padLeft(2, '0');
  final minutes = (offset.inMinutes.abs() % 60).toString().padLeft(2, '0');
  return '$base$sign$hours:$minutes';
}

class RouteRepository {
  RouteRepository(this._api);

  final ApiClient _api;

  Future<Recommendation> recommend(RecommendationRequest request) async {
    final data = await _api.post('/routes/recommend', data: request.toJson());
    return Recommendation.fromJson((data as Map).cast<String, dynamic>());
  }

  Future<List<Recommendation>> compareTimes(
      RecommendationRequest request, List<DateTime> times) async {
    final health = await _api.get('/health');
    if (health is! Map || health['capabilities'] is! List ||
        !(health['capabilities'] as List).contains('compare-times')) {
      throw AppFailure(FailureKind.server,
          'This NightWise server needs an update to compare departures.');
    }
    final data = await _api.post('/routes/compare-times',
        receiveTimeout: const Duration(minutes: 3),
        data: {
          'journey': request.toJson(),
          'departureTimes': times.map(isoWithOffset).toList(),
        });
    return (data as List)
        .whereType<Map>()
        .map((j) => Recommendation.fromJson(j.cast<String, dynamic>()))
        .toList();
  }

  Future<List<PlaceResult>> searchPlaces(
    String query, {
    LatLngPoint? near,
  }) async {
    final data = await _api.get('/places/search', query: {
      'q': query,
      if (near != null) 'lat': near.lat,
      if (near != null) 'lng': near.lng,
    });
    if (data is! List) return const [];
    return data
        .whereType<Map>()
        .map((e) => PlaceResult.fromJson(e.cast<String, dynamic>()))
        .toList();
  }

  Future<Map<String, dynamic>> upstreamHealth() async {
    final data = await _api.get('/routes/upstream-health');
    return (data as Map).cast<String, dynamic>();
  }
}
