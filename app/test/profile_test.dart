import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:nightwise/core/api/api_client.dart';
import 'package:nightwise/core/api/token_store.dart';
import 'package:nightwise/core/errors/app_failure.dart';
import 'package:nightwise/core/models/models.dart';
import 'package:nightwise/core/theme/theme.dart';
import 'package:nightwise/data/auth/auth_repository.dart';
import 'package:nightwise/data/profile/profile_repository.dart';
import 'package:nightwise/features/profile/profile_screen.dart';
import 'package:nightwise/providers/app_providers.dart';

const session = Session(
    userId: 'test-user',
    email: 'test@example.com',
    role: 'user',
    accessToken: 'test-access',
    refreshToken: 'test-refresh');

class MemoryStore extends TokenStore {
  Session? sessionValue = session;
  bool failClear = false;
  @override
  Future<Session?> read() async => sessionValue;
  @override
  Future<void> clear() async {
    if (failClear) throw StateError('Secure storage unavailable');
    sessionValue = null;
  }
}

class OfflineApi extends ApiClient {
  OfflineApi() : super(tokenStore: MemoryStore());
  final pending = Completer<dynamic>();
  @override
  Future<dynamic> post(String path, {Object? data, Duration? receiveTimeout}) =>
      pending.future;
}

class FakeProfileRepository extends ProfileRepository {
  FakeProfileRepository() : super(OfflineApi());
  bool fail = false;
  int calls = 0;
  final deleted = <int>[];
  UserSettings settings =
      const UserSettings(defaultMode: 'vehicle', vehicleType: 'two_wheeler');
  List<SavedRoute> routes = [];
  @override
  Future<UserProfile> profile() async {
    calls++;
    if (fail) {
      throw AppFailure(FailureKind.network, 'Cannot load profile offline.');
    }
    return UserProfile(
        userId: session.userId,
        email: session.email,
        displayName:
            '👩🏽‍💻 A very long profile display name for small screens',
        role: 'user',
        createdAt: DateTime(2026),
        settings: settings,
        reportsSubmitted: 3,
        votesCast: 4,
        savedRoutes: routes);
  }

  @override
  Future<UserSettings> updateSettings(UserSettings value) async =>
      settings = value;
  @override
  Future<void> deleteSavedRoute(int id) async {
    deleted.add(id);
    routes = routes.where((route) => route.id != id).toList();
  }
}

Future<ProviderContainer> mountProfile(WidgetTester tester,
    {required FakeProfileRepository repository,
    MemoryStore? store,
    Size size = const Size(360, 700),
    double textScale = 1}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  final container = ProviderContainer(overrides: [
    authRepositoryProvider.overrideWithValue(
        AuthRepository(api: OfflineApi(), store: store ?? MemoryStore())),
    profileRepositoryProvider.overrideWithValue(repository),
  ]);
  addTearDown(container.dispose);
  await container.read(authControllerProvider.notifier).restore();
  final router = GoRouter(initialLocation: '/profile', routes: [
    GoRoute(path: '/profile', builder: (_, __) => const ProfileScreen()),
    GoRoute(
        path: '/auth',
        builder: (_, __) => const Scaffold(body: Text('Login screen'))),
    GoRoute(
        path: '/home',
        builder: (_, __) => const Scaffold(body: Text('Map screen'))),
  ]);
  addTearDown(router.dispose);
  await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: MaterialApp.router(
        routerConfig: router,
        theme: NwTheme.light(),
        builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context)
                .copyWith(textScaler: TextScaler.linear(textScale)),
            child: child!),
      )));
  await tester.pumpAndSettle();
  return container;
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  test('logout clears local credentials even while server never responds',
      () async {
    final store = MemoryStore();
    final repo = AuthRepository(api: OfflineApi(), store: store);
    await repo.logout().timeout(const Duration(seconds: 1));
    expect(await store.read(), isNull);
  });

  for (final scenario in [
    (const Size(320, 640), 1.0),
    (const Size(360, 700), 1.8),
    (const Size(1100, 850), 1.0),
  ]) {
    testWidgets(
        'profile scrolls without overflow at ${scenario.$1}, text ${scenario.$2}',
        (tester) async {
      await mountProfile(tester,
          repository: FakeProfileRepository(),
          size: scenario.$1,
          textScale: scenario.$2);
      expect(tester.takeException(), isNull);
      expect(find.widgetWithText(OutlinedButton, 'Log out'), findsOneWidget);
      await tester.ensureVisible(find.text('Delete account'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Delete account').hitTestable(), findsOneWidget);
    });
  }

  testWidgets('logout requires confirmation and clears private trip state',
      (tester) async {
    final store = MemoryStore();
    final container = await mountProfile(tester,
        repository: FakeProfileRepository(), store: store);
    container.read(originProvider.notifier).state =
        const LatLngPoint(12.97, 77.6);
    container.read(modeProvider.notifier).state = 'vehicle';
    await tester.tap(find.widgetWithText(OutlinedButton, 'Log out'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(await store.read(), isNotNull);
    await tester.tap(find.widgetWithText(OutlinedButton, 'Log out'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'Log out').last);
    await tester.pumpAndSettle();
    expect(find.text('Login screen'), findsOneWidget);
    expect(await store.read(), isNull);
    expect(container.read(authControllerProvider).valueOrNull, isNull);
    expect(container.read(originProvider), isNull);
    expect(container.read(modeProvider), 'walk');
    expect(tester.takeException(), isNull);
  });

  testWidgets('trip-defaults dialog fits a narrow screen with larger text',
      (tester) async {
    await mountProfile(tester,
        repository: FakeProfileRepository(),
        size: const Size(320, 640),
        textScale: 1.8);
    await tester.ensureVisible(find.text('Edit'));
    await tester.tap(find.text('Edit'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('secure storage failure shows feedback and allows retry',
      (tester) async {
    final store = MemoryStore()..failClear = true;
    final container = await mountProfile(tester,
        repository: FakeProfileRepository(), store: store);
    await tester.tap(find.widgetWithText(OutlinedButton, 'Log out'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'Log out').last);
    await tester.pumpAndSettle();
    expect(find.text('Could not log out securely. Please try again.'),
        findsOneWidget);
    expect(container.read(authControllerProvider).valueOrNull, isNotNull);
    expect(tester.takeException(), isNull);
  });

  testWidgets('failed profile can be retried and logout stays reachable',
      (tester) async {
    final repo = FakeProfileRepository()..fail = true;
    await mountProfile(tester, repository: repo);
    expect(find.text('Cannot load profile offline.'), findsOneWidget);
    expect(find.widgetWithText(OutlinedButton, 'Log out').hitTestable(),
        findsOneWidget);
    repo.fail = false;
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('Trip defaults'), findsOneWidget);
    expect(repo.calls, 2);
    expect(tester.takeException(), isNull);
  });

  testWidgets('preferences save and saved route removal refresh the page',
      (tester) async {
    final repo = FakeProfileRepository()
      ..routes = [
        SavedRoute(
            id: 1,
            label: 'Home',
            mode: 'walk',
            origin: const LatLngPoint(12.97, 77.6),
            destination: const LatLngPoint(12.98, 77.61),
            createdAt: DateTime(2026))
      ];
    final container = await mountProfile(tester, repository: repo);
    await tester.ensureVisible(find.text('Edit'));
    await tester.tap(find.text('Edit'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Walking').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(repo.settings.defaultMode, 'walk');
    expect(container.read(modeProvider), 'walk');
    await tester.ensureVisible(find.byTooltip('Remove saved route'));
    await tester.tap(find.byTooltip('Remove saved route'));
    await tester.pumpAndSettle();
    expect(repo.deleted, isEmpty);
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();
    expect(repo.deleted, [1]);
    expect(find.textContaining('No saved routes yet.'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
