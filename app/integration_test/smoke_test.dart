import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:nightwise/main.dart' as app;
import 'package:nightwise/core/config.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const email = String.fromEnvironment('NIGHTWISE_TEST_EMAIL');
  const password = String.fromEnvironment('NIGHTWISE_TEST_PASSWORD');
  testWidgets('launch and optionally plan and compare on device', (tester) async {
    Future<void> waitFor(Finder finder, {int seconds = 120}) async {
      for (var i = 0; i < seconds * 2; i++) {
        if (finder.evaluate().isNotEmpty) return;
        await tester.pump(const Duration(milliseconds: 500));
      }
      expect(finder, findsWidgets);
    }
    app.main();
    await waitFor(find.text('Skip'), seconds: 30);
    if (email.isEmpty || password.isEmpty) {
      await tester.tap(find.text('Skip'));
      await waitFor(find.text('Welcome back'), seconds: 20);
      await tester.tap(find.text('Create account').first);
      await waitFor(find.textContaining('Create your NightWise account'), seconds: 20);
      return;
    }
    await tester.tap(find.text('Skip'));
    await waitFor(find.byType(TextFormField));
    await tester.enterText(find.byType(TextFormField).at(0), email);
    await tester.enterText(find.byType(TextFormField).at(1), password);
    await tester.tap(find.text('Sign In'));
    await waitFor(find.text('Choose a destination'));
    await tester.tap(find.text('Choose a destination'));
    await waitFor(find.byTooltip('Enter coordinates'), seconds: 20);
    await tester.tap(find.byTooltip('Enter coordinates'));
    await waitFor(find.text('Latitude'), seconds: 20);
    await tester.enterText(find.widgetWithText(TextFormField, 'Latitude'), '12.9763');
    await tester.enterText(find.widgetWithText(TextFormField, 'Longitude'), '77.5925');
    await tester.tap(find.text('Use point'));
    await waitFor(find.text('Compare night routes'), seconds: 20);
    await tester.tap(find.text('Compare night routes'));
    await waitFor(find.text('Compare departure times'), seconds: 180);
    await tester.tap(find.text('Compare departure times'));
    await waitFor(find.text('Compare'), seconds: 20);
    await tester.tap(find.text('Compare'));
    await waitFor(find.textContaining('confidence'), seconds: 240);
  });

  test('live API supports authenticated departure comparison', () async {
    final api = Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl,
        receiveTimeout: const Duration(minutes: 4)));
    final health = await api.get('/health');
    expect(health.data['capabilities'], contains('compare-times'));
    final login = await api.post('/auth/login', data: {'email': email, 'password': password});
    final token = login.data['data']['accessToken'];
    final first = DateTime.now().toUtc().add(const Duration(minutes: 5));
    final times = [first, first.add(const Duration(hours: 1))];
    final response = await api.post('/routes/compare-times',
      options: Options(headers: {'Authorization': 'Bearer $token'}),
      data: {
        'journey': {
          'origin': {'lat': 12.9756, 'lng': 77.6040},
          'destination': {'lat': 12.9763, 'lng': 77.5925},
          'mode': 'walk', 'departureTime': first.toIso8601String(),
          'userPrefs': {'safetyVsTime': 0.8},
        },
        'departureTimes': times.map((t) => t.toIso8601String()).toList(),
      });
    expect(response.data['data'], hasLength(2));
    for (final result in response.data['data']) {
      expect(result['routes'], isNotEmpty);
    }
    api.close();
  }, skip: email.isEmpty || password.isEmpty);
}
