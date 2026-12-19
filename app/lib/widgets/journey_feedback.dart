import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/theme/theme.dart';
import '../providers/app_providers.dart';

class JourneyFeedback extends ConsumerStatefulWidget {
  const JourneyFeedback(
      {super.key, required this.routeRef, required this.segmentCount});
  final String routeRef;
  final int segmentCount;
  @override
  ConsumerState<JourneyFeedback> createState() => _JourneyFeedbackState();
}

class _JourneyFeedbackState extends ConsumerState<JourneyFeedback> {
  final random = Random.secure();
  late final String journeyRef =
      'j_${List.generate(16, (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0')).join()}';
  final comment = TextEditingController();
  String category = 'lighting';
  String value = 'unsure';
  int? segment;
  bool busy = false;
  String? message;
  @override
  void dispose() {
    comment.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      message = null;
    });
    try {
      await ref.read(apiClientProvider).post('/me/journey-feedback', data: {
        'journeyRef': journeyRef,
        'routeRef': widget.routeRef,
        if (segment != null) 'segmentRef': segment,
        'category': category,
        'value': value,
        if (comment.text.trim().isNotEmpty) 'comment': comment.text.trim(),
      });
      if (mounted)
        setState(() {
          message = 'Feedback submitted for review.';
          comment.clear();
        });
    } catch (e) {
      if (mounted) setState(() => message = 'Could not submit feedback. $e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: const Text('Share journey feedback', style: NwText.h3),
          subtitle:
              const Text('Optional observations help review data accuracy.'),
          children: [
            DropdownButton<String>(
                value: category,
                isExpanded: true,
                items: const {
                  'lighting': 'Was the street adequately lit?',
                  'open_places': 'Were nearby places open?',
                  'activity': 'Was pedestrian activity present?',
                  'access': 'Was the road accessible?',
                  'accuracy': 'Did the route information match conditions?',
                  'usefulness': 'Was the information useful?',
                }
                    .entries
                    .map((e) => DropdownMenuItem(
                        value: e.key,
                        child: Text(e.value, overflow: TextOverflow.ellipsis)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => category = v);
                }),
            DropdownButton<int>(
                value: segment ?? 0,
                isExpanded: true,
                items: [
                  const DropdownMenuItem(
                      value: 0, child: Text('Whole journey')),
                  for (var i = 1; i <= widget.segmentCount; i++)
                    DropdownMenuItem(value: i, child: Text('Stretch $i')),
                ],
                onChanged: (v) => setState(() => segment = v == 0 ? null : v)),
            Wrap(spacing: 8, children: [
              for (final v in ['yes', 'no', 'unsure'])
                ChoiceChip(
                    label: Text(v),
                    selected: value == v,
                    onSelected: (_) => setState(() => value = v))
            ]),
            TextField(
                controller: comment,
                maxLength: 500,
                maxLines: 2,
                decoration:
                    const InputDecoration(labelText: 'Comment (optional)')),
            FilledButton(
                onPressed: busy ? null : submit,
                child: Text(busy ? 'Submitting…' : 'Submit feedback')),
            if (message != null) Text(message!, style: NwText.small),
          ]);
}
