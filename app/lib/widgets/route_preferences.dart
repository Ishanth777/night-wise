import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/theme/theme.dart';
import '../providers/app_providers.dart';

const defaultRoutePriorities = <String, double>{
  'lights': 0.8,
  'shops': 0.8,
  'activity': 0.8,
  'emergency': 0.8,
  'isolation': 0.8,
  'duration': 0.4,
  'distance': 0.3,
};

class RoutePreferencesButton extends ConsumerStatefulWidget {
  const RoutePreferencesButton({super.key});
  @override
  ConsumerState<RoutePreferencesButton> createState() =>
      _RoutePreferencesButtonState();
}

class _RoutePreferencesButtonState
    extends ConsumerState<RoutePreferencesButton> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        final profile = await ref.read(profileProvider.future);
        if (!mounted || ref.read(routePrioritiesProvider) != null) return;
        final raw = profile.settings.priorities;
        if (raw != null) ref.read(routePrioritiesProvider.notifier).state = raw;
      } catch (_) {
        /* Profile loading can be retried when opening preferences. */
      }
    });
  }

  Future<void> _open() async {
    var values = <String, double>{...defaultRoutePriorities, ...?ref.read(routePrioritiesProvider)};
    final result = await showModalBottomSheet<Map<String, double>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: NwColors.panel,
      builder: (context) => StatefulBuilder(
          builder: (context, setSheetState) => SafeArea(
                child: ListView(
                    shrinkWrap: true,
                    padding: const EdgeInsets.all(20),
                    children: [
                      const Text('Route preferences', style: NwText.h2),
                      const Text(
                          'Adjust ranking priorities. Environmental scores stay the same.',
                          style: NwText.bodyMuted),
                      Wrap(spacing:8, children:[
                        for (final preset in const {
                          'Walking activity': {'lights':1.0,'shops':1.0,'activity':0.8,'emergency':0.7,'isolation':1.0,'duration':0.3,'distance':0.3},
                          'Nearby help': {'lights':0.7,'shops':0.5,'activity':0.5,'emergency':1.0,'isolation':0.8,'duration':0.4,'distance':0.3},
                          'Shorter trip': {'lights':0.5,'shops':0.5,'activity':0.5,'emergency':0.5,'isolation':0.5,'duration':1.0,'distance':1.0},
                        }.entries)
                          ActionChip(label:Text(preset.key),onPressed:()=>setSheetState(()=>values=Map.of(preset.value))),
                      ]),
                      for (final item in const {
                        'lights': 'Lighting evidence',
                        'shops': 'Open establishments',
                        'activity': 'Street activity',
                        'emergency': 'Nearby help',
                        'isolation': 'Fewer isolated stretches',
                        'duration': 'Shorter time',
                        'distance': 'Shorter distance',
                      }.entries)
                        Row(children: [
                          Expanded(
                              child: Text(item.value, style: NwText.label)),
                          Expanded(
                              child: Slider(
                                  value: values[item.key]!,
                                  onChanged: (v) => setSheetState(
                                      () => values[item.key] = v))),
                        ]),
                      TextButton(
                          onPressed: () => setSheetState(
                              () => values = Map.of(defaultRoutePriorities)),
                          child: const Text('Restore defaults')),
                      FilledButton(
                          onPressed: () => Navigator.pop(context, values),
                          child: const Text('Apply preferences')),
                    ]),
              )),
    );
    if (result == null || !mounted) return;
    try {
      await ref
          .read(apiClientProvider)
          .patch('/me/settings', data: {'priorities': result});
      if (!mounted) return;
      ref.read(routePrioritiesProvider.notifier).state = result;
      ref.invalidate(profileProvider);
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  @override
  Widget build(BuildContext context) => TextButton.icon(
      onPressed: _open,
      icon: const Icon(Icons.tune_rounded, size: 18),
      label: const Text('Route preferences'));
}
