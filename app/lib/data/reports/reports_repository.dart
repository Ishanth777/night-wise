import '../../core/api/api_client.dart';
import '../../core/models/models.dart';

class ReportReceipt {
  const ReportReceipt({
    required this.id,
    required this.status,
    required this.duplicatesNearby,
    required this.moderationNotice,
    required this.point,
    required this.kind,
    required this.submittedAt,
  });

  final String id;
  final String status;
  final int duplicatesNearby;
  final String moderationNotice;
  final LatLngPoint point;
  final ReportKind kind;
  final DateTime submittedAt;

  factory ReportReceipt.fromJson(Map<String, dynamic> json, String notice,
      {required LatLngPoint point, required ReportKind kind}) {
    final hint =
        (json['duplicateHint'] as Map?)?.cast<String, dynamic>() ?? const {};
    return ReportReceipt(
      id: '${json['id']}',
      status: '${json['status']}',
      duplicatesNearby: (hint['nearbySameKind24h'] as num?)?.toInt() ?? 0,
      moderationNotice: notice,
      point: point,
      kind: kind,
      submittedAt: DateTime.now(),
    );
  }
}

class ReportsRepository {
  ReportsRepository(this._api);

  final ApiClient _api;

  Future<ReportReceipt> create({
    required ReportKind kind,
    required int severity,
    required LatLngPoint at,
    String? note,
  }) async {
    final data = (await _api.post('/reports', data: {
      'kind': kind.apiValue,
      'severity': severity,
      'lat': at.lat,
      'lng': at.lng,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    })) as Map;
    const notice =
        'Report published and factored into nearby safety scores. Reports are anonymous; only a hashed device fingerprint is stored.';
    return ReportReceipt.fromJson(data.cast<String, dynamic>(), notice,
        point: at, kind: kind);
  }

  Future<List<CommunityReport>> nearby({
    required LatLngPoint at,
    int radiusM = 800,
  }) async {
    final data = await _api.get('/reports/nearby', query: {
      'lat': at.lat,
      'lng': at.lng,
      'radiusM': radiusM,
    });
    if (data is! List) return const [];
    return data
        .whereType<Map>()
        .map((e) => CommunityReport.fromJson(e.cast<String, dynamic>()))
        .toList();
  }

  /// Confirm (`confirm`) or deny (`deny`) a published report. The backend
  /// treats votes as a moderation signal, never as a direct publish switch.
  Future<Map<String, dynamic>> vote(
      {required int id, required String vote}) async {
    final data = await _api.post('/reports/$id/vote', data: {'vote': vote});
    return (data as Map).cast<String, dynamic>();
  }
}
