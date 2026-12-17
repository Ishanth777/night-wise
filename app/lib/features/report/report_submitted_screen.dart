import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/theme.dart';
import '../../data/reports/reports_repository.dart';
import '../../widgets/nw_kit.dart';

class ReportSubmittedScreen extends StatelessWidget {
  const ReportSubmittedScreen({super.key, required this.receipt});
  final ReportReceipt receipt;

  @override
  Widget build(BuildContext context) {
    final when = receipt.submittedAt.toLocal();
    final status = receipt.status.replaceAll('_', ' ');
    return Scaffold(
      backgroundColor: NwColors.canvas,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 700),
            child: ListView(
                padding: const EdgeInsets.fromLTRB(18, 12, 18, 24),
                children: [
                  Row(children: [
                    NwIconButton(
                        icon: Icons.arrow_back_rounded,
                        tooltip: 'Back',
                        onPressed: () => context.go('/community')),
                    const SizedBox(width: 12),
                    const NwLogo(size: 34),
                    const SizedBox(width: 8),
                    const NwWordmark(),
                    const Spacer(),
                    NwIconButton(
                        icon: Icons.settings_outlined,
                        tooltip: 'Profile settings',
                        onPressed: () => context.push('/profile'))
                  ]),
                  const SizedBox(height: 34),
                  const Icon(Icons.check_circle_outline_rounded,
                      color: NwColors.safest, size: 86),
                  const SizedBox(height: 14),
                  Text('Safety report submitted',
                      textAlign: TextAlign.center,
                      style: NwText.display.copyWith(fontSize: 27)),
                  const SizedBox(height: 10),
                  const Text(
                      'Thanks for contributing a local observation. Your published report becomes a community signal for environmental route estimates.',
                      textAlign: TextAlign.center,
                      style: NwText.bodyMuted),
                  const SizedBox(height: 24),
                  NwCard(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              const Icon(Icons.description_outlined,
                                  color: NwColors.textMuted),
                              const SizedBox(width: 12),
                              Expanded(
                                  child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                    const Text('Report ID',
                                        style: NwText.bodyMuted),
                                    Text('#${receipt.id}', style: NwText.h3)
                                  ])),
                              NwPill(
                                  label: status,
                                  icon: Icons.hourglass_top_rounded,
                                  color: NwColors.warning,
                                  background: NwColors.canvas)
                            ]),
                            const Divider(height: 28),
                            _ReceiptLine(
                                icon: Icons.warning_amber_rounded,
                                label: 'Incident',
                                value: receipt.kind.label),
                            _ReceiptLine(
                                icon: Icons.location_on_outlined,
                                label: 'Location',
                                value: receipt.point.toString()),
                            _ReceiptLine(
                                icon: Icons.schedule_rounded,
                                label: 'Submitted',
                                value:
                                    '${TimeOfDay.fromDateTime(when).format(context)}, ${when.day} ${_month(when.month)} ${when.year}'),
                          ])),
                  const SizedBox(height: 14),
                  NwCard(
                      padding: const EdgeInsets.all(16),
                      child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(Icons.verified_user_outlined,
                                color: NwColors.safest, size: 28),
                            const SizedBox(width: 12),
                            Expanded(
                                child: Text(receipt.moderationNotice,
                                    style: NwText.bodyMuted))
                          ])),
                  const SizedBox(height: 22),
                  NwActionButton(
                      label: 'Back to Home',
                      icon: Icons.home_outlined,
                      onPressed: () => context.go('/home')),
                  Center(
                      child: TextButton.icon(
                          onPressed: () => context.go('/community'),
                          icon: const Icon(Icons.arrow_forward_rounded),
                          label: const Text('View community reports'))),
                ]),
          ),
        ),
      ),
    );
  }

  String _month(int n) => const [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec'
      ][n - 1];
}

class _ReceiptLine extends StatelessWidget {
  const _ReceiptLine(
      {required this.icon, required this.label, required this.value});
  final IconData icon;
  final String label;
  final String value;
  @override
  Widget build(BuildContext context) => Padding(
      padding: const EdgeInsets.only(bottom: 15),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, color: NwColors.textMuted),
        const SizedBox(width: 12),
        SizedBox(width: 82, child: Text(label, style: NwText.bodyMuted)),
        Expanded(child: Text(value, style: NwText.label))
      ]));
}
