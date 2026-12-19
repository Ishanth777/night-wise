import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/theme/theme.dart';
import 'router.dart';

class NightWiseApp extends ConsumerWidget {
  const NightWiseApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    return MaterialApp.router(
      title: 'NightWise',
      debugShowCheckedModeBanner: false,
      theme: NwTheme.dark(),
      routerConfig: router,
    );
  }
}
