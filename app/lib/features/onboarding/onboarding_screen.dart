import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/theme/theme.dart';
import '../../widgets/nw_kit.dart';

/// The signed-out landing screen follows the NightWise opening-card reference.
class OnboardingScreen extends StatelessWidget {
  const OnboardingScreen({super.key});

  Future<void> _continue(BuildContext context) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('nightwise.onboarded', true);
    } catch (_) {
      // The welcome screen remains usable if local preferences are unavailable.
    }
    if (context.mounted) context.go('/auth');
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final wide = size.width >= 1020;
    final side = wide ? 48.0 : 24.0;

    return Scaffold(
      backgroundColor: NwColors.canvas,
      body: Stack(
        children: [
          Positioned.fill(
            child: wide
                ? Align(
                    alignment: Alignment.centerRight,
                    child: SizedBox(
                      width: size.width * .51,
                      child: const _LandingArtwork(),
                    ),
                  )
                : Opacity(
                    opacity: .28,
                    child: Image.asset(
                      'assets/images/landing_nightwise_art.jpg',
                      fit: BoxFit.cover,
                      // The source is square and the woman sits left of center.
                      // Centering the crop keeps her in frame on tall phones;
                      // centerRight was cutting her almost entirely off-screen.
                      alignment: Alignment.center,
                    ),
                  ),
          ),
          SafeArea(
            child: Padding(
              padding: EdgeInsets.fromLTRB(side, 22, side, 22),
              child: Column(
                children: [
                  Row(
                    children: [
                      const NwLogo(size: 42),
                      const SizedBox(width: 12),
                      const NwWordmark(size: 21),
                      const Spacer(),
                      TextButton.icon(
                        onPressed: () => _continue(context),
                        icon: const Icon(Icons.arrow_forward_rounded, size: 18),
                        label: const Text('Skip'),
                        style:
                            TextButton.styleFrom(foregroundColor: NwColors.ink),
                      ),
                    ],
                  ),
                  Expanded(
                    child: Align(
                      alignment: wide ? Alignment.centerLeft : Alignment.center,
                      child: ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: wide ? size.width * .49 : 660,
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: wide
                              ? CrossAxisAlignment.start
                              : CrossAxisAlignment.center,
                          children: [
                            Text.rich(
                              const TextSpan(children: [
                                TextSpan(text: 'Routes ranked\nby '),
                                TextSpan(
                                    text: 'safety',
                                    style: TextStyle(color: NwColors.accent)),
                                TextSpan(text: ', not speed.'),
                              ]),
                              textAlign:
                                  wide ? TextAlign.left : TextAlign.center,
                              style: TextStyle(
                                fontFamily: 'SpaceGrotesk',
                                fontSize: wide ? 58 : 42,
                                height: 1.02,
                                letterSpacing: -1.7,
                                fontWeight: FontWeight.w700,
                                color: NwColors.ink,
                              ),
                            ),
                            const SizedBox(height: 18),
                            Text(
                              'NightWise helps you compare routes in Bengaluru using nearby activity and support signals.',
                              textAlign:
                                  wide ? TextAlign.left : TextAlign.center,
                              style: NwText.bodyMuted.copyWith(
                                  fontSize: wide ? 18 : 15, height: 1.5),
                            ),
                            const SizedBox(height: 24),
                            Wrap(
                              alignment: wide
                                  ? WrapAlignment.start
                                  : WrapAlignment.center,
                              spacing: 18,
                              runSpacing: 12,
                              children: const [
                                _LandingFeature(Icons.shield_outlined,
                                    'Safety-first routing'),
                                _LandingFeature(Icons.location_on_outlined,
                                    'Route insights'),
                                _LandingFeature(
                                    Icons.groups_outlined, 'Community reports'),
                              ],
                            ),
                            const SizedBox(height: 30),
                            ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 300),
                              child: NwActionButton(
                                label: 'Get Started',
                                icon: Icons.arrow_forward_rounded,
                                onPressed: () => _continue(context),
                              ),
                            ),
                            const SizedBox(height: 14),
                            TextButton.icon(
                              onPressed: () => showModalBottomSheet<void>(
                                context: context,
                                backgroundColor: NwColors.panel,
                                builder: (context) => const SafeArea(
                                  child: Padding(
                                    padding: EdgeInsets.all(24),
                                    child: Text(
                                      'Night activity scores estimate nearby open places, main-road coverage, help points and gaps. They support your decision and do not guarantee personal safety.',
                                      style: NwText.bodyMuted,
                                    ),
                                  ),
                                ),
                              ),
                              icon:
                                  const Icon(Icons.keyboard_arrow_down_rounded),
                              label: const Text('Learn More'),
                              style: TextButton.styleFrom(
                                  foregroundColor: NwColors.textMuted),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _LandingFeature extends StatelessWidget {
  const _LandingFeature(this.icon, this.label);
  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 20, color: NwColors.ink),
          const SizedBox(width: 7),
          Text(label, style: NwText.small.copyWith(color: NwColors.textMuted)),
        ],
      );
}

class _LandingArtwork extends StatelessWidget {
  const _LandingArtwork();

  @override
  Widget build(BuildContext context) => Stack(
        fit: StackFit.expand,
        children: [
          Image.asset(
            'assets/images/landing_nightwise_art.jpg',
            fit: BoxFit.contain,
            alignment: Alignment.centerRight,
          ),
          const DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.centerLeft,
                end: Alignment.centerRight,
                stops: [0, .2, .5, 1],
                colors: [
                  NwColors.canvas,
                  Color(0xCC000000),
                  Color(0x22000000),
                  Colors.transparent,
                ],
              ),
            ),
          ),
          const DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.bottomCenter,
                end: Alignment.topCenter,
                stops: [0, .12, .24, 1],
                colors: [
                  NwColors.canvas,
                  NwColors.canvas,
                  Color(0x99000000),
                  Colors.transparent,
                ],
              ),
            ),
          ),
        ],
      );
}
