import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/models/models.dart';
import '../../providers/app_providers.dart';
import '../../widgets/night_map.dart';

class LightingScreen extends ConsumerStatefulWidget {
  const LightingScreen({super.key});
  @override
  ConsumerState<LightingScreen> createState() => _LightingScreenState();
}

class _LightingScreenState extends ConsumerState<LightingScreen> {
  LatLngPoint center = kDefaultCenter;
  LatLngPoint? selected;
  List<Map<String, dynamic>> points = [];
  bool loading = false;
  String? error;
  int sequence = 0;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => load());
  }

  Future<void> load() async {
    final seq = ++sequence;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final data = await ref.read(apiClientProvider).get('/lighting/nearby',
          query: {...center.toJson(), 'radiusM': 1500});
      if (!mounted || seq != sequence) return;
      setState(() {
        points = [
          for (final p in (data as List).whereType<Map>())
            p.cast<String, dynamic>()
        ];
      });
    } catch (_) {
      if (mounted && seq == sequence)
        setState(() => error = 'Could not load streetlight records.');
    } finally {
      if (mounted && seq == sequence) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(
          title: const Text('Streetlight map'),
          leading: BackButton(onPressed: () => context.pop())),
      body: Column(children: [
        SizedBox(
            height: 260,
            child: NightMap(
                center: center,
                zoom: 15,
                origin: selected,
                lightPoints: [
                  for (final p in points)
                    LatLngPoint((p['lat'] as num).toDouble(),
                        (p['lng'] as num).toDouble())
                ],
                onTap: (p) {
                  setState(() {
                    center = p;
                    selected = null;
                  });
                  load();
                })),
        const Padding(
            padding: EdgeInsets.all(12),
            child: Text(
                'Tap the map to search nearby. Inventory shows lamp locations, and audits show observed condition.')),
        Expanded(
            child: loading
                ? const Center(child: CircularProgressIndicator())
                : error != null
                    ? Center(
                        child: TextButton(
                            onPressed: load, child: Text(error! + ' Retry')))
                    : points.isEmpty
                        ? const Center(
                            child: Text('No mapped records in this area.'))
                        : ListView.builder(
                            itemCount: points.length,
                            itemBuilder: (context, i) {
                              final p = points[i];
                              return ListTile(
                                  leading: const Icon(Icons.lightbulb_outline),
                                  title: Text(p['kind'] == 'audit'
                                      ? 'Field audit · ${p['condition']}'
                                      : 'Mapped lamp · condition unknown'),
                                  subtitle: Text(
                                      '${p['source']} · ${p['observed_at'] ?? 'Date unknown'}'),
                                  onTap: () => setState(() {
                                        center = LatLngPoint(
                                            (p['lat'] as num).toDouble(),
                                            (p['lng'] as num).toDouble());
                                        selected = center;
                                      }));
                            })),
      ]));
}
