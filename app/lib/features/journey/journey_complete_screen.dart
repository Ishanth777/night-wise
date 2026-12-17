import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/theme.dart';
import '../../widgets/night_map.dart';
import '../../widgets/nw_kit.dart';
import '../navigation/navigation_screen.dart';

class JourneyCompleteScreen extends ConsumerStatefulWidget {
  const JourneyCompleteScreen({super.key, required this.args});
  final NavigationArgs args;

  @override
  ConsumerState<JourneyCompleteScreen> createState() =>
      _JourneyCompleteScreenState();
}

class _JourneyCompleteScreenState extends ConsumerState<JourneyCompleteScreen> {
  String? _feedback;

  @override
  Widget build(BuildContext context) {
    final args = widget.args;
    final route = args.route;
    final safe = route.label == 'safest';
    final accent = safe ? NwColors.safest : NwColors.fastest;
    final openPlaces = route.indicators['shops']?.score;
    final helpPoints = route.indicators['emergency']?.score;
    final coverage = route.indicators['lights']?.score;
    return Scaffold(
      backgroundColor: NwColors.canvas,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 760),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 24),
              children: [
                Row(children: [
                  const NwLogo(size: 34),
                  const SizedBox(width: 8),
                  const NwWordmark(),
                  const Spacer(),
                  NwIconButton(
                      icon: Icons.settings_outlined,
                      tooltip: 'Profile settings',
                      onPressed: () => context.push('/profile'))
                ]),
                const SizedBox(height: 18),
                const Icon(Icons.check_circle_outline_rounded,
                    color: NwColors.safest, size: 66),
                const SizedBox(height: 10),
                Text('Journey complete',
                    textAlign: TextAlign.center,
                    style: NwText.display.copyWith(fontSize: 28)),
                const SizedBox(height: 8),
                Center(
                    child: NwPill(
                        label: 'You\'ve arrived',
                        icon: Icons.verified_user_outlined,
                        color: NwColors.safest,
                        background: NwColors.canvas)),
                const SizedBox(height: 20),
                NwCard(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    SizedBox(
                        height: 190,
                        child: ClipRRect(
                            borderRadius: BorderRadius.circular(18),
                            child: NightMap(
                                center: args.destination,
                                zoom: 14.8,
                                routes: [route],
                                highlightedRouteId: route.routeId,
                                origin: args.origin,
                                destination: args.destination))),
                    const SizedBox(height: 14),
                    _JourneyLine(
                        icon: Icons.trip_origin,
                        label: 'From',
                        value: args.origin.toString()),
                    _JourneyLine(
                        icon: Icons.flag_outlined,
                        label: 'To',
                        value: args.destination.toString()),
                    _JourneyLine(
                        icon: args.mode == 'walk'
                            ? Icons.directions_walk
                            : Icons.directions_car,
                        label: 'Travel mode',
                        value: args.mode == 'walk' ? 'Walking' : 'Driving'),
                    _JourneyLine(
                        icon: Icons.schedule,
                        label: 'Time taken',
                        value: route.summary.durationText),
                    _JourneyLine(
                        icon: Icons.route_outlined,
                        label: 'Distance',
                        value: route.summary.distanceText),
                    const SizedBox(height: 8),
                    Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: accent)),
                        child: Text(
                            '${route.labelTitle} route · Night activity ${route.summary.safetyScore}/100',
                            textAlign: TextAlign.center,
                            style: NwText.label.copyWith(color: accent))),
                  ]),
                ),
                const SizedBox(height: 12),
                NwCard(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Your night journey', style: NwText.h3),
                          const SizedBox(height: 14),
                          Row(children: [
                            _JourneyMetric(
                                label: 'Open activity pts',
                                value: _count(openPlaces)),
                            _JourneyMetric(
                                label: 'Help access pts',
                                value: _count(helpPoints)),
                            _JourneyMetric(
                                label: 'Lighting pts', value: _count(coverage)),
                          ]),
                          const SizedBox(height: 8),
                          const NwDataNote(
                              text:
                                  'Route activity is an estimate based on available data. It is not a guarantee of personal safety.'),
                        ])),
                const SizedBox(height: 12),
                NwCard(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('How did this route feel?',
                              style: NwText.h3),
                          const SizedBox(height: 12),
                          Row(children: [
                            for (final item in [
                              (
                                'Comfortable',
                                Icons.sentiment_satisfied_outlined
                              ),
                              ('Okay', Icons.sentiment_neutral_outlined),
                              (
                                'Uncomfortable',
                                Icons.sentiment_dissatisfied_outlined
                              )
                            ])
                              Expanded(
                                  child: Padding(
                                      padding: const EdgeInsets.only(right: 6),
                                      child: OutlinedButton(
                                          onPressed: () => setState(
                                              () => _feedback = item.$1),
                                          style: OutlinedButton.styleFrom(
                                              side: BorderSide(
                                                  color: _feedback == item.$1
                                                      ? NwColors.safest
                                                      : NwColors.lineStrong),
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                      vertical: 10)),
                                          child: Column(children: [
                                            Icon(item.$2, size: 20),
                                            const SizedBox(height: 4),
                                            Text(item.$1,
                                                textAlign: TextAlign.center,
                                                style: NwText.small)
                                          ]))))
                          ]),
                          if (_feedback != null)
                            const Padding(
                                padding: EdgeInsets.only(top: 6),
                                child: Text(
                                    'Thanks for sharing how your journey felt.',
                                    style: NwText.small)),
                          const Divider(height: 20),
                          ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: const Icon(Icons.warning_amber_rounded),
                              title: const Text('Report a concern',
                                  style: NwText.label),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => context.push('/report',
                                  extra: args.destination)),
                        ])),
                const SizedBox(height: 18),
                NwActionButton(
                    label: 'Done',
                    icon: Icons.check_rounded,
                    onPressed: () => context.go('/home')),
              ],
            ),
          ),
        ),
      ),
    );
  }

  String _count(int? value) => value?.toString() ?? '—';
}

class _JourneyLine extends StatelessWidget {
  const _JourneyLine(
      {required this.icon, required this.label, required this.value});
  final IconData icon;
  final String label;
  final String value;
  @override
  Widget build(BuildContext context) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        Icon(icon, size: 19, color: NwColors.textMuted),
        const SizedBox(width: 12),
        SizedBox(width: 96, child: Text(label, style: NwText.small)),
        Expanded(
            child: Text(value,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: NwText.label))
      ]));
}

class _JourneyMetric extends StatelessWidget {
  const _JourneyMetric({required this.label, required this.value});
  final String label;
  final String value;
  @override
  Widget build(BuildContext context) => Expanded(
          child: Column(children: [
        Text(value, style: NwText.h2.copyWith(color: NwColors.safest)),
        const SizedBox(height: 3),
        Text(label, textAlign: TextAlign.center, style: NwText.small)
      ]));
}
