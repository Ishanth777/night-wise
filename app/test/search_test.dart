import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/theme/theme.dart';
import 'package:nightwise/data/routes/route_repository.dart';
import 'package:nightwise/features/search/search_screen.dart';
import 'package:nightwise/providers/app_providers.dart';

class SearchRepository extends Fake implements RouteRepository {
  final queries = <String>[];

  @override
  Future<List<PlaceResult>> searchPlaces(String query,
      {LatLngPoint? near}) async {
    queries.add(query);
    return const [
      PlaceResult(
          id: 'osm_node_123',
          name: 'Test landmark',
          lat: 12.9756,
          lng: 77.6040),
    ];
  }
}

void main() {
  testWidgets('typing does not geocode; Search and keyboard submission do',
      (tester) async {
    final repository = SearchRepository();
    await tester.pumpWidget(ProviderScope(
      overrides: [routeRepositoryProvider.overrideWithValue(repository)],
      child: MaterialApp(theme: NwTheme.light(), home: const SearchScreen()),
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'MG Road');
    await tester.pump(const Duration(seconds: 2));
    expect(repository.queries, isEmpty);
    expect(find.text('No places found'), findsNothing);
    expect(find.text('Press Search or Enter to find matching places.'),
        findsOneWidget);

    await tester.tap(find.widgetWithText(TextButton, 'Search'));
    await tester.pumpAndSettle();
    expect(repository.queries, ['MG Road']);
    expect(find.text('Test landmark'), findsOneWidget);
    expect(find.text('Place results © OpenStreetMap contributors'),
        findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Cubbon Park');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(repository.queries, ['MG Road', 'Cubbon Park']);
  });
}
