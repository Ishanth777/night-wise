import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../core/errors/app_failure.dart';
import '../core/models/models.dart';
import '../core/theme/theme.dart';
import '../providers/app_providers.dart';

class CompareDeparturesButton extends ConsumerWidget {
  const CompareDeparturesButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final request = ref.watch(recommendationRequestProvider);
    if (request == null) return const SizedBox.shrink();
    return TextButton.icon(
      icon: const Icon(Icons.schedule_rounded),
      label: const Text('Compare departure times'),
      onPressed: () => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: NwColors.panel,
        builder: (_) => _CompareSheet(first: request.departureTime),
      ),
    );
  }
}

class _CompareSheet extends ConsumerStatefulWidget {
  const _CompareSheet({required this.first});
  final DateTime first;

  @override
  ConsumerState<_CompareSheet> createState() => _CompareSheetState();
}

class _CompareSheetState extends ConsumerState<_CompareSheet> {
  late DateTime second = widget.first.add(const Duration(minutes: 90));
  List<Recommendation>? results;
  String? error;
  bool loading = false;

  Future<void> pick() async {
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(second.toLocal()),
    );
    if (time == null || !mounted) return;
    final first = widget.first.toLocal();
    var date =
        DateTime(first.year, first.month, first.day, time.hour, time.minute);
    if (date.isBefore(first)) date = date.add(const Duration(days: 1));
    setState(() {
      second = date;
      results = null;
      error = null;
    });
  }

  Future<void> compare() async {
    if (loading) return;
    final request = ref.read(recommendationRequestProvider);
    if (request == null) {
      setState(() => error = 'Plan a journey before comparing departures.');
      return;
    }
    if (second.isAtSameMomentAs(widget.first)) {
      setState(() => error = 'Choose a different departure time.');
      return;
    }
    setState(() {
      loading = true;
      results = null;
      error = null;
    });
    try {
      final data = await ref
          .read(routeRepositoryProvider)
          .compareTimes(request, [widget.first, second]);
      if (!mounted) return;
      setState(() {
        results = data;
        if (data.isEmpty)
          error = 'No comparison was returned. Please try again.';
      });
    } on AppFailure catch (e) {
      if (mounted) {
        setState(() => error = e.kind == FailureKind.unknown
            ? 'Could not compare departures. Please try again.'
            : e.message);
      }
    } catch (_) {
      if (mounted) {
        setState(() => error = 'Could not compare departures. Please try again.');
      }
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
              maxHeight: MediaQuery.sizeOf(context).height * 0.85),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(20),
            children: [
              const Text('Compare departure times', style: NwText.h2),
              Text(
                  'First departure  ${DateFormat('EEE HH:mm').format(widget.first.toLocal())}',
                  style: NwText.bodyMuted),
              OutlinedButton.icon(
                onPressed: loading ? null : pick,
                icon: const Icon(Icons.schedule),
                label: Text(
                    'Second departure  ${DateFormat('EEE HH:mm').format(second.toLocal())}'),
              ),
              FilledButton(
                onPressed: loading ? null : compare,
                child: loading
                    ? const Row(mainAxisSize: MainAxisSize.min, children: [
                        SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2)),
                        SizedBox(width: 10),
                        Text('Comparing routes…'),
                      ])
                    : const Text('Compare'),
              ),
              if (loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Text(
                      'Checking both departures can take a little while.',
                      style: NwText.bodyMuted),
                ),
              if (error != null)
                Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text(error!, style: NwText.bodyMuted)),
              if (results != null && results!.isNotEmpty)
                LayoutBuilder(builder: (context, constraints) {
                  final cards =
                      results!.map((rec) => _DepartureCard(rec: rec)).toList();
                  if (constraints.maxWidth >= 320 && cards.length == 2) {
                    return Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          for (final card in cards) Expanded(child: card)
                        ]);
                  }
                  return Column(children: cards);
                }),
              const Text(
                  'Opening hours are schedules when available. Conditions can change.',
                  style: NwText.small),
            ],
          ),
        ),
      );
}

class _DepartureCard extends StatelessWidget {
  const _DepartureCard({required this.rec});
  final Recommendation rec;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(DateFormat('EEE HH:mm').format(rec.computedFor.toLocal()),
                style: NwText.h3),
            for (final route in rec.routes) ...[
              const SizedBox(height: 10),
              Text(route.labelTitle, style: NwText.label),
              Text(
                  '${route.summary.durationText} · ${route.summary.assessmentAvailable ? '${route.summary.safetyScore} points' : 'No estimate'}',
                  style: NwText.bodyMuted),
              Text('${(route.summary.confidence * 100).round()}% confidence',
                  style: NwText.small),
            ],
          ]),
        ),
      );
}
