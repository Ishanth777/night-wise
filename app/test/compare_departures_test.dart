import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/theme/theme.dart';
import 'package:nightwise/data/routes/route_repository.dart';
import 'package:nightwise/providers/app_providers.dart';
import 'package:nightwise/widgets/compare_departures.dart';

class CompareRepository extends Fake implements RouteRepository {
  final response = Completer<List<Recommendation>>();
  List<DateTime>? times;

  @override
  Future<List<Recommendation>> compareTimes(
      RecommendationRequest request, List<DateTime> times) {
    this.times = times;
    return response.future;
  }
}

void main() {
  testWidgets('compare shows progress and then results', (tester) async {
    final repo = CompareRepository();
    final first = DateTime.now().add(const Duration(minutes: 5));
    final request = RecommendationRequest(
      origin: const LatLngPoint(12.97, 77.60),
      destination: const LatLngPoint(12.98, 77.61),
      mode: 'walk',
      departureTime: first,
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        routeRepositoryProvider.overrideWithValue(repo),
        recommendationRequestProvider.overrideWith((ref) => request),
      ],
      child: MaterialApp(
          theme: NwTheme.light(),
          home: const Scaffold(body: CompareDeparturesButton())),
    ));
    await tester.tap(find.text('Compare departure times'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Compare'));
    await tester.pump();
    expect(find.text('Comparing routes…'), findsOneWidget);
    expect(repo.times, hasLength(2));
    repo.response.complete([
      for (final time in repo.times!)
        Recommendation.fromJson(
            {'computedFor': time.toIso8601String(), 'routes': []}),
    ]);
    await tester.pumpAndSettle();
    expect(find.text('Comparing routes…'), findsNothing);
    expect(find.byType(Card), findsNWidgets(2));
  });
}
