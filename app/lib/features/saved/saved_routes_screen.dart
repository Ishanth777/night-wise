import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/errors/app_failure.dart';
import '../../core/models/models.dart';
import '../../core/theme/theme.dart';
import '../../providers/app_providers.dart';
import '../../widgets/nw_kit.dart';
import '../../widgets/nw_shell.dart';

class SavedRoutesScreen extends ConsumerWidget {
  const SavedRoutesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(profileProvider);
    final wide = NwBreakpoints.isWide(context);
    return NwAppShell(
        current: 'profile',
        scrollBody: true,
        child: Padding(
          padding: EdgeInsets.fromLTRB(
              wide ? 32 : 16, wide ? 26 : 14, wide ? 32 : 16, 20),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              NwIconButton(
                  icon: Icons.arrow_back_rounded,
                  tooltip: 'Back to profile',
                  onPressed: () => context.pop()),
              const SizedBox(width: 10),
              const NwLogo(size: 32),
              const SizedBox(width: 7),
              const NwWordmark(),
              const Spacer(),
              NwIconButton(
                  icon: Icons.refresh_rounded,
                  tooltip: 'Refresh saved routes',
                  onPressed: () => ref.invalidate(profileProvider))
            ]),
            const SizedBox(height: 22),
            Text('SAVED', style: NwText.eyebrow),
            const SizedBox(height: 5),
            Text('Saved routes', style: NwText.display),
            const SizedBox(height: 6),
            const Text(
                'Quickly compare a trusted journey again. Route information is refreshed when you navigate.',
                style: NwText.bodyMuted),
            const SizedBox(height: 20),
            async.when(
              loading: () => const Padding(
                  padding: EdgeInsets.all(36),
                  child: Center(child: CircularProgressIndicator())),
              error: (error, _) => NwErrorState(
                  title: 'Saved routes unavailable',
                  message: error is AppFailure
                      ? error.message
                      : 'Could not load your saved routes.',
                  onRetry: () => ref.invalidate(profileProvider)),
              data: (profile) => profile.savedRoutes.isEmpty
                  ? NwEmptyState(
                      icon: Icons.bookmark_border_rounded,
                      title: 'No saved routes yet',
                      message:
                          'Compare a journey and save a route from its options.',
                      action: () => context.go('/home'),
                      actionLabel: 'Plan a route')
                  : Column(children: [
                      for (final route in profile.savedRoutes)
                        Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: _SavedRouteCard(
                                route: route,
                                onOpen: () {
                                  ref.read(originProvider.notifier).state =
                                      route.origin;
                                  ref.read(destinationProvider.notifier).state =
                                      PlaceResult(
                                          id: 'saved_${route.id}',
                                          name: route.label,
                                          lat: route.destination.lat,
                                          lng: route.destination.lng);
                                  ref.read(modeProvider.notifier).state =
                                      route.mode;
                                  context.go('/home');
                                },
                                onDelete: () async {
                                  final yes = await showDialog<bool>(
                                      context: context,
                                      builder: (ctx) => AlertDialog(
                                              title: const Text(
                                                  'Remove saved route?'),
                                              content: Text(
                                                  'Remove “${route.label}” from your saved routes?'),
                                              actions: [
                                                TextButton(
                                                    onPressed: () =>
                                                        Navigator.pop(
                                                            ctx, false),
                                                    child:
                                                        const Text('Cancel')),
                                                TextButton(
                                                    onPressed: () =>
                                                        Navigator.pop(
                                                            ctx, true),
                                                    child: const Text('Remove'))
                                              ]));
                                  if (yes != true || !context.mounted) return;
                                  try {
                                    await ref
                                        .read(profileRepositoryProvider)
                                        .deleteSavedRoute(route.id);
                                    ref.invalidate(profileProvider);
                                  } catch (e) {
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(SnackBar(
                                              content: Text(e is AppFailure
                                                  ? e.message
                                                  : 'Could not remove route.')));
                                    }
                                  }
                                }))
                    ]),
            ),
            const SizedBox(height: 12),
            const NwDataNote(
                text:
                    'Saved routes store your chosen endpoints and travel mode. NightWise fetches current route estimates when you compare them again.'),
          ]),
        ));
  }
}

class _SavedRouteCard extends StatelessWidget {
  const _SavedRouteCard(
      {required this.route, required this.onOpen, required this.onDelete});
  final SavedRoute route;
  final VoidCallback onOpen;
  final VoidCallback onDelete;
  @override
  Widget build(BuildContext context) => NwCard(
      padding: const EdgeInsets.all(15),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(
              route.mode == 'walk'
                  ? Icons.directions_walk_rounded
                  : Icons.directions_car_outlined,
              color: NwColors.safest),
          const SizedBox(width: 10),
          Expanded(
              child: Text(route.label,
                  style: NwText.h3,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis)),
          IconButton(
              tooltip: 'Delete route',
              onPressed: onDelete,
              icon: const Icon(Icons.delete_outline_rounded))
        ]),
        const SizedBox(height: 4),
        Text('${route.origin}  →  ${route.destination}',
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: NwText.bodyMuted),
        const SizedBox(height: 12),
        SizedBox(
            width: double.infinity,
            child: NwActionButton(
                label: 'Compare again',
                icon: Icons.route_outlined,
                onPressed: onOpen))
      ]));
}
