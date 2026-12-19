import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'core/models/models.dart';
import 'data/reports/reports_repository.dart';
import 'core/theme/theme.dart';
import 'features/auth/auth_screen.dart';
import 'features/community/community_reports_screen.dart';
import 'features/emergency/emergency_screen.dart';
import 'features/home/home_screen.dart';
import 'features/lighting/lighting_screen.dart';
import 'features/journey/journey_complete_screen.dart';
import 'features/navigation/navigation_screen.dart';
import 'features/onboarding/onboarding_screen.dart';
import 'features/profile/profile_screen.dart';
import 'features/report/report_screen.dart';
import 'features/routes/routes_screen.dart';
import 'features/saved/saved_routes_screen.dart';
import 'features/report/report_submitted_screen.dart';
import 'features/safety/safety_details_screen.dart';
import 'features/search/search_screen.dart';
import 'features/splash/splash_screen.dart';
import 'providers/app_providers.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref.listen(authControllerProvider, (_, __) => refresh.value++);
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refresh,
    redirect: (context, state) {
      final auth = ref.read(authControllerProvider);
      final location = state.matchedLocation;
      final public =
          location == '/' || location == '/auth' || location == '/onboarding';
      // A PWA/browser may be relaunched directly at #/auth. Route through the
      // splash once so the secure session is restored before building auth UI.
      if (auth.isLoading && location != '/') return '/';
      final signedIn = auth.valueOrNull != null;
      if (!signedIn && !public) return '/auth';
      if (signedIn && location == '/auth') return '/home';
      return null;
    },
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(
        path: '/auth',
        builder: (context, state) => const AuthScreen(),
      ),
      GoRoute(
        path: '/home',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const HomeScreen()),
      ),
      GoRoute(
        path: '/search',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const SearchScreen()),
      ),
      GoRoute(
        path: '/routes',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const RoutesScreen()),
      ),
      GoRoute(
        path: '/navigation',
        pageBuilder: (context, state) {
          final args = state.extra;
          return _fadeSlidePage(
            state,
            args is NavigationArgs
                ? NavigationScreen(args: args)
                : const _MissingArgumentScreen(),
          );
        },
      ),
      GoRoute(
        path: '/journey-complete',
        pageBuilder: (context, state) => _fadeSlidePage(
          state,
          state.extra is NavigationArgs
              ? JourneyCompleteScreen(args: state.extra as NavigationArgs)
              : const _MissingArgumentScreen(),
        ),
      ),
      GoRoute(
        path: '/report-submitted',
        pageBuilder: (context, state) => _fadeSlidePage(
          state,
          state.extra is ReportReceipt
              ? ReportSubmittedScreen(receipt: state.extra as ReportReceipt)
              : const _MissingArgumentScreen(),
        ),
      ),
      GoRoute(
        path: '/saved',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const SavedRoutesScreen()),
      ),
      GoRoute(
        path: '/safety',
        pageBuilder: (context, state) {
          final route = state.extra;
          return _fadeSlidePage(
            state,
            route is RouteOption
                ? SafetyDetailsScreen(route: route)
                : const _MissingArgumentScreen(),
          );
        },
      ),
      GoRoute(
        path: '/emergency',
        pageBuilder: (context, state) {
          final extra = state.extra;
          return _fadeSlidePage(
            state,
            EmergencyScreen(point: extra is LatLngPoint ? extra : null),
          );
        },
      ),
      GoRoute(
        path: '/report',
        pageBuilder: (context, state) {
          final extra = state.extra;
          return _fadeSlidePage(
            state,
            ReportScreen(point: extra is LatLngPoint ? extra : null),
          );
        },
      ),
      GoRoute(
        path: '/lighting',
        pageBuilder: (context, state) => _fadeSlidePage(state, const LightingScreen()),
      ),
      GoRoute(
        path: '/profile',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const ProfileScreen()),
      ),
      GoRoute(
        path: '/community',
        pageBuilder: (context, state) =>
            _fadeSlidePage(state, const CommunityReportsScreen()),
      ),
    ],
    errorBuilder: (context, state) => Scaffold(
      appBar: AppBar(title: const Text('Page not found')),
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.explore_off_outlined,
                size: 48, color: NwColors.textMuted),
            const SizedBox(height: 12),
            Text(
              'We could not open that screen (${state.uri}).',
              style: const TextStyle(color: NwColors.textMuted),
            ),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: () => context.go('/home'),
              child: const Text('Back to map'),
            ),
          ],
        ),
      ),
    ),
  );
});

class _MissingArgumentScreen extends StatelessWidget {
  const _MissingArgumentScreen();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Route unavailable')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.route_outlined,
                  size: 48, color: NwColors.textMuted),
              const SizedBox(height: 12),
              const Text(
                'This screen needs a route selection. Start again from the map.',
                textAlign: TextAlign.center,
                style: TextStyle(color: NwColors.textMuted, height: 1.5),
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: () => context.go('/home'),
                child: const Text('Back to map'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

CustomTransitionPage<void> _fadeSlidePage(GoRouterState state, Widget child) {
  return CustomTransitionPage<void>(
    key: state.pageKey,
    child: child,
    transitionDuration: const Duration(milliseconds: 240),
    reverseTransitionDuration: const Duration(milliseconds: 200),
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      final curved = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );
      return FadeTransition(
        opacity: curved,
        child: SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, 0.025),
            end: Offset.zero,
          ).animate(curved),
          child: child,
        ),
      );
    },
  );
}
