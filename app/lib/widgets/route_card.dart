import 'package:flutter/material.dart';

import '../core/models/models.dart';
import '../core/theme/theme.dart';
import '../core/utils/route_classification.dart';
import '../core/utils/warnings.dart';
import 'nw_kit.dart';
import 'score_badge.dart';

/// A route comparison card in the NightWise design system:
/// - Safest route: #C6F36A lime highlights & selected border
/// - Fastest route: #FF4545 red highlights & badge
/// - Other routes: neutral grey (#858585 / #666666)
class RouteCard extends StatelessWidget {
  const RouteCard({
    super.key,
    required this.route,
    required this.selected,
    required this.onTap,
    this.role,
    this.compact = false,
    this.rank,
  });

  final RouteOption route;
  final bool selected;
  final VoidCallback onTap;
  final RouteRole? role;
  final bool compact;
  final int? rank;

  @override
  Widget build(BuildContext context) {
    final summary = route.summary;
    final limitedLight = route.hasLimitedLightingData;
    final effectiveRole = role ??
        RouteRole(
          isFastest: route.label == 'fastest',
          isSafest: route.label == 'safest',
        );
    final borderColor = selected
        ? (effectiveRole.isSafest
            ? NwColors.safest
            : effectiveRole.isFastest
                ? NwColors.fastest
                : NwColors.ink)
        : NwColors.line;
    final indicatorColor = effectiveRole.isSafest
        ? NwColors.safest
        : effectiveRole.isFastest
            ? NwColors.fastest
            : (selected ? NwColors.routeAlt : NwColors.routeInactive);
    const foreground = NwColors.ink;
    const muted = NwColors.textMuted;

    return Semantics(
      button: true,
      selected: selected,
      label: '${route.labelTitle} route, ${summary.durationText}, '
          '${summary.distanceText}, night activity score ${summary.safetyScore} out of 100',
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(NwRadii.card),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
            padding: EdgeInsets.all(compact ? 14 : 17),
            decoration: BoxDecoration(
              color: selected ? NwColors.elevated : NwColors.panel,
              borderRadius: BorderRadius.circular(NwRadii.card),
              border: Border.all(
                color: borderColor,
                width: selected ? 1.5 : 1.0,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (summary.scoreLow != null && summary.assessmentAvailable) ...[
                  Text('Evidence sensitivity: ${summary.scoreLow}–${summary.scoreHigh} / 100',
                    style: const TextStyle(color: NwColors.textMuted, fontSize: 12)),
                  if (summary.rankingDistinguishable == false)
                    const Text('Available evidence does not clearly separate these routes.',
                      style: TextStyle(color: NwColors.textMuted, fontSize: 12)),
                  const SizedBox(height: 8),
                ],
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              if (rank != null)
                                Text(
                                  rank!.toString().padLeft(2, '0'),
                                  style: TextStyle(
                                    fontFamily: 'Inter',
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w600,
                                    letterSpacing: 0.8,
                                    color: indicatorColor,
                                  ),
                                ),
                              if (effectiveRole.isSafest)
                                const _LabelTag(
                                  label: 'SAFEST',
                                  kind: _TagKind.safest,
                                ),
                              if (effectiveRole.isFastest)
                                const _LabelTag(
                                  label: 'FASTEST',
                                  kind: _TagKind.fastest,
                                ),
                              if (effectiveRole.isOther)
                                _LabelTag(
                                  label: route.labelTitle.toUpperCase(),
                                  kind: _TagKind.other,
                                ),
                            ],
                          ),
                          const SizedBox(height: 9),
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text(
                                summary.durationText,
                                style: TextStyle(
                                  fontFamily: 'Inter',
                                  fontSize: compact ? 23 : 26,
                                  fontWeight: FontWeight.w600,
                                  height: 1,
                                  letterSpacing: -0.6,
                                  color: foreground,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Padding(
                                padding: const EdgeInsets.only(bottom: 2),
                                child: Text(
                                  '· ${summary.distanceText}',
                                  style: const TextStyle(
                                    fontFamily: 'Inter',
                                    fontSize: 13,
                                    fontWeight: FontWeight.w500,
                                    color: muted,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    ScoreBadge(
                      score: summary.safetyScore,
                      available: summary.assessmentAvailable,
                      size: compact ? 52 : 60,
                      onDark: false,
                    ),
                  ],
                ),
                const SizedBox(height: 13),
                NwProgressBar(
                  value: summary.assessmentAvailable ? summary.safetyScore / 100 : 0,
                  height: 5,
                  color: indicatorColor,
                  track: NwColors.line,
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        summary.assessmentAvailable ? 'Night activity points · not a safety rating' : 'Insufficient evidence',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontFamily: 'Inter',
                          fontSize: 11.5,
                          fontWeight: FontWeight.w500,
                          color: muted,
                        ),
                      ),
                    ),
                    if (!compact) ...[
                      const SizedBox(width: 8),
                      ConfidencePill(
                          confidence: summary.confidence, onDark: false),
                    ],
                  ],
                ),
                if (!compact && summary.tradeOff.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text(
                    summary.tradeOff,
                    style: TextStyle(
                      fontFamily: 'Inter',
                      fontSize: 12,
                      height: 1.35,
                      color: muted,
                    ),
                  ),
                ],
                if (!compact &&
                    (limitedLight || route.warnings.isNotEmpty)) ...[
                  const SizedBox(height: 11),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (limitedLight)
                        StatusChip(
                          label: 'lighting not field-verified',
                          icon: Icons.nightlight_round,
                          color: selected
                              ? NwColors.onDarkMuted
                              : NwColors.textMuted,
                          background:
                              selected ? Colors.transparent : NwColors.canvas,
                        ),
                      if (limitedLight && route.warnings.isNotEmpty)
                        const SizedBox(height: 6),
                      if (route.warnings.isNotEmpty)
                        NwDataNote(
                          text: humanizeWarning(route.warnings.first),
                          icon: Icons.info_outline_rounded,
                          color: NwColors.textMuted,
                          background: NwColors.canvas,
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

enum _TagKind { safest, fastest, other }

class _LabelTag extends StatelessWidget {
  const _LabelTag({
    required this.label,
    required this.kind,
  });

  final String label;
  final _TagKind kind;

  @override
  Widget build(BuildContext context) {
    final Color bg;
    final Color fg;
    final IconData icon;
    switch (kind) {
      case _TagKind.safest:
        bg = NwColors.safestSoft;
        fg = NwColors.safest;
        icon = Icons.shield_outlined;
      case _TagKind.fastest:
        bg = NwColors.fastestSoft;
        fg = NwColors.fastest;
        icon = Icons.bolt_rounded;
      case _TagKind.other:
        bg = NwColors.elevated;
        fg = NwColors.textMuted;
        icon = Icons.alt_route_rounded;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(NwRadii.chip),
        border: Border.all(
          color: kind == _TagKind.other
              ? NwColors.line
              : fg.withValues(alpha: 0.45),
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 11, color: fg),
          const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              fontFamily: 'Inter',
              fontSize: 9.5,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.7,
              color: fg,
            ),
          ),
        ],
      ),
    );
  }
}
