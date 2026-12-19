import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/models/models.dart';
import '../../core/theme/theme.dart';
import '../../core/utils/warnings.dart';
import '../../widgets/indicator_bar.dart';
import '../../widgets/nw_kit.dart';
import '../../widgets/score_badge.dart';

String evidenceDate(dynamic value) {
  final date = value is String ? DateTime.tryParse(value) : null;
  return date == null ? 'Source date unknown' : DateFormat.yMMMd().format(date.toLocal());
}

class SafetyDetailsScreen extends ConsumerWidget {
  const SafetyDetailsScreen({super.key, required this.route});

  final RouteOption route;

  static const _order = [
    'shops',
    'lights',
    'emergency',
    'cameras',
    'activity',
    'community',
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final indicators = [
      for (final key in _order)
        if (route.indicators[key] != null) route.indicators[key]!,
    ];
    final wide = NwBreakpoints.isWide(context);

    return Scaffold(
      backgroundColor: NwColors.canvas,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 760),
            child: Column(
              children: [
                Padding(
                  padding:
                      EdgeInsets.fromLTRB(wide ? 0 : 16, 14, wide ? 0 : 16, 0),
                  child: Row(
                    children: [
                      NwIconButton(
                        icon: Icons.arrow_back_rounded,
                        tooltip: 'Back to routes',
                        size: 44,
                        onPressed: () => context.canPop()
                            ? context.pop()
                            : context.go('/home'),
                      ),
                      const Spacer(),
                      const NwWordmark(size: 15),
                      const Spacer(),
                      const SizedBox(width: 44),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView(
                    padding: EdgeInsets.fromLTRB(
                        wide ? 0 : 16, 18, wide ? 0 : 16, 32),
                    children: [
                      Text('NIGHT ACTIVITY SCORE', style: NwText.eyebrow),
                      const SizedBox(height: 6),
                      Text('What goes into these points', style: NwText.h1),
                      const SizedBox(height: 8),
                      Text(
                        'More points mean more listed activity and support along the route. '
                        'This is an activity estimate, not a safety rating. Missing data '
                        'stays visible.',
                        style: NwText.bodyMuted,
                      ),
                      const SizedBox(height: 18),
                      _ScoreHero(route: route),
                      if (route.summary.scoreLow != null) NwCard(child: Text(
                        'Evidence sensitivity: ${route.summary.scoreLow}–${route.summary.scoreHigh} points. '
                        'This is a heuristic range for missing evidence, not a statistical confidence interval.',
                        style: NwText.bodyMuted)),
                      if (route.accessibility.isNotEmpty) NwCard(child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Text('Pedestrian accessibility', style: NwText.h2),
                          Text('Mapped samples: ${route.accessibility['total']}; steps: ${route.accessibility['steps']}; '
                            'sidewalk: ${route.accessibility['sidewalk']}; wheelchair yes: ${route.accessibility['wheelchairYes']}; '
                            'unknown: ${route.accessibility['wheelchairUnknown']}.', style: NwText.bodyMuted),
                          const Text('Mapped tags do not guarantee accessible passage.', style: NwText.small),
                        ])),
                      if (route.explanation['evidenceCoverage'] is Map)
                        NwCard(child: ExpansionTile(title:const Text('Evidence coverage'), children:[
                          for (final e in (route.explanation['evidenceCoverage'] as Map).entries)
                            ListTile(title:Text('${e.key}'), subtitle:Text(
                              (e.value as Map).entries.map((v) => '${v.key}: ${((v.value as num)*100).round()}%').join(' · '))),
                        ])),
                      if (route.explanation.isNotEmpty)
                        NwCard(
                          child: ExpansionTile(
                            title: const Text('How this route was ranked'),
                            children: [
                              for (final entry in const {
                                'baseScore': 'Length-weighted score',
                                'riskPenalty': 'Low-score stretch penalty',
                                'darkPenalty': 'Verified lighting penalty',
                                'endpointPenalty': 'Endpoint penalty',
                              }.entries)
                                if (route.explanation[entry.key] is num)
                                  ListTile(
                                    dense: true,
                                    title: Text(entry.value),
                                    trailing: Text(
                                        '${route.explanation[entry.key]} pts'),
                                  ),
                              if (route.explanation['cappedByLowData'] == true)
                                const ListTile(
                                    title: Text(
                                        'Score capped due to limited evidence.')),
                            ],
                          ),
                        ),
                      const SizedBox(height: 18),
                      const NwSectionHeading(
                        eyebrow: 'INDICATORS',
                        title: 'What shaped this score',
                      ),
                      const SizedBox(height: 10),
                      NwCard(
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                        child: Column(
                          children: [
                            for (final indicator in indicators)
                              IndicatorBar(indicator: indicator),
                          ],
                        ),
                      ),
                      if (indicators.any((i) =>
                          i.status == 'limited_data' ||
                          i.status == 'unknown' ||
                          i.status == 'daytime_not_applicable')) ...[
                        const SizedBox(height: 10),
                        Builder(builder: (context) {
                          final missingNames = indicators
                              .where((i) =>
                                  i.status == 'limited_data' ||
                                  i.status == 'unknown')
                              .map((i) => i.label)
                              .toList();
                          final daytimeIgnored = indicators
                              .any((i) => i.status == 'daytime_not_applicable');
                          final parts = <String>[
                            if (daytimeIgnored)
                              'Street lighting is not used during daytime (6 AM–6 PM).',
                            if (missingNames.isNotEmpty)
                              'Data was missing for ${missingNames.join(', ')}.',
                            'Configured weights are renormalized across available indicators.',
                          ];
                          return Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: NwColors.warningSoft,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Icon(
                                  Icons.info_outline_rounded,
                                  size: 16,
                                  color: NwColors.warning,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    parts.join(' '),
                                    style: const TextStyle(
                                      fontFamily: 'Inter',
                                      fontSize: 12,
                                      height: 1.45,
                                      color: NwColors.ink,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          );
                        }),
                      ],
                      if (route.warnings.isNotEmpty) ...[
                        const SizedBox(height: 22),
                        const NwSectionHeading(
                          eyebrow: 'WARNINGS',
                          title: 'Things to know',
                        ),
                        const SizedBox(height: 10),
                        for (final warning in _humanWarnings(route.warnings))
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: NwColors.warningSoft,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(
                                    Icons.warning_amber_rounded,
                                    size: 16,
                                    color: NwColors.warning,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      warning,
                                      style: const TextStyle(
                                        fontFamily: 'Inter',
                                        fontSize: 12,
                                        height: 1.45,
                                        color: NwColors.ink,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                      const NwSectionHeading(
                        eyebrow: 'PROVENANCE',
                        title: 'Data reliability',
                      ),
                      const SizedBox(height: 10),
                      for (final i in indicators)
                        ExpansionTile(
                            tilePadding: EdgeInsets.zero,
                            title: Text(i.label),
                            subtitle: Text(
                                '${i.details['evidenceStatus'] ?? i.status} · ${(i.avgConfidence * 100).round()}% confidence'),
                            children: [
                              Padding(
                                  padding: const EdgeInsets.only(bottom: 12),
                                  child: Text(
                                      'Source  ${i.details['source'] ?? i.basis}\n'
                                      'Source updated  ${evidenceDate(i.details['updatedAt'])}\n'
                                      'Coverage  ${(((i.details['coverage'] as num?)?.toDouble() ?? 0) * 100).round()}%\n'
                                      'Score contribution  ${i.details['contribution'] ?? 'Unknown'}\n'
                                      'Confidence contribution  ${i.details['confidenceContribution'] ?? 'Unknown'}'
                                      "${i.details['missingReason'] == null ? '' : '\n${i.details['missingReason']}'}",
                                      style: NwText.bodyMuted))
                            ]),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          NwPill(
                            label:
                                'lighting: ${route.streetlightProvenance.replaceAll('_', ' ')}',
                            icon: Icons.lightbulb_outline,
                            color: route.hasLimitedLightingData
                                ? NwColors.textMuted
                                : NwColors.ink,
                            background: route.hasLimitedLightingData
                                ? NwColors.panel
                                : NwColors.accentSoft,
                            border: route.hasLimitedLightingData,
                          ),
                          NwPill(
                            label: route.usesGooglePlaces
                                ? 'hours: Google Maps + known gaps'
                                : 'hours: OSM + known gaps',
                            icon: Icons.schedule_rounded,
                          ),
                          const NwPill(
                            label: 'community: moderated',
                            icon: Icons.forum_outlined,
                          ),
                        ],
                      ),
                      if (route.usesGooglePlaces)
                        const Padding(
                            padding: EdgeInsets.only(top: 10),
                            child: Text(
                                'Business and facility data from Google Maps',
                                style: TextStyle(fontSize: 12))),
                      if (route.dataNotes.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Text(route.dataNotes, style: NwText.small),
                      ],
                      const SizedBox(height: 18),
                      const NwDataNote(
                        text:
                            'NightWise activity scores are mapped-data estimates, not '
                            'guarantees of personal safety. Trust your instincts — if a '
                            'street feels wrong, leave it.',
                        icon: Icons.info_outline_rounded,
                      ),
                      const SizedBox(height: 16),
                      OutlinedButton.icon(
                        onPressed: () {
                          final midpoint = route.coordinates.isEmpty
                              ? null
                              : route
                                  .coordinates[route.coordinates.length ~/ 2];
                          context.push(
                            '/report',
                            extra: midpoint == null
                                ? null
                                : LatLngPoint(midpoint[1], midpoint[0]),
                          );
                        },
                        icon: const Icon(Icons.flag_outlined, size: 18),
                        label: const Text('Report an issue on this route'),
                      ),
                      const SizedBox(height: 8),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  static List<String> _humanWarnings(List<String> raw) {
    final seen = <String>{};
    for (final warning in raw) {
      seen.add(humanizeWarning(warning));
    }
    return seen.toList();
  }
}

class _ScoreHero extends StatelessWidget {
  const _ScoreHero({required this.route});
  final RouteOption route;

  @override
  Widget build(BuildContext context) {
    final summary = route.summary;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: NwColors.ink,
        borderRadius: BorderRadius.circular(NwRadii.card),
      ),
      child: Row(
        children: [
          ScoreBadge(
              score: summary.safetyScore,
              size: 84,
              onDark: true,
              available: summary.assessmentAvailable),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: NwColors.accent,
                    borderRadius: BorderRadius.circular(7),
                  ),
                  child: Text(
                    route.labelTitle.toUpperCase(),
                    style: const TextStyle(
                      fontFamily: 'Inter',
                      fontSize: 9.5,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.7,
                      color: NwColors.onDark,
                    ),
                  ),
                ),
                const SizedBox(height: 9),
                Text(
                  '${summary.durationText} · ${summary.distanceText}',
                  style: const TextStyle(
                    fontFamily: 'SpaceGrotesk',
                    fontSize: 22,
                    fontWeight: FontWeight.w600,
                    letterSpacing: -0.5,
                    color: NwColors.onDark,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Activity points · not a safety rating · '
                  '${(summary.confidence * 100).round()}% data confidence',
                  style: const TextStyle(
                    fontFamily: 'Inter',
                    fontSize: 11.5,
                    color: NwColors.onDarkMuted,
                  ),
                ),
                if (summary.tradeOff.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    summary.tradeOff,
                    style: const TextStyle(
                      fontFamily: 'Inter',
                      fontSize: 11.5,
                      height: 1.4,
                      color: NwColors.onDarkMuted,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
