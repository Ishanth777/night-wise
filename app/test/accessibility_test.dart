import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/theme/theme.dart';
import 'package:nightwise/widgets/nw_kit.dart';

void main() {
  testWidgets('icon actions have labels and adequate tap targets', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(MaterialApp(theme: NwTheme.dark(),
      home: Scaffold(body: Center(child: NwIconButton(
        icon: Icons.close, tooltip: 'Close', size: 38,
        filledColor: NwColors.accent, onPressed: () {},
      )))));
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    semantics.dispose();
  });

  test('lime surfaces use black foreground', () {
    expect(ThemeData.estimateBrightnessForColor(NwColors.accent), Brightness.light);
  });
}
