import 'package:flutter/material.dart';

/// NightWise design system — "quiet map" language.
///
/// A warm paper canvas, near-black ink, one lime accent and a grayscale map.
/// The palette is deliberately narrow: safety states always pair colour with a
/// word or icon, never colour alone (accessibility requirement).
class NwColors {
  const NwColors._();

  // Surfaces (Final NightWise Dark System)
  static const canvas = Color(0xFF000000);
  static const canvasDeep = Color(0xFF0A0A0A);
  static const surface = Color(0xFF0A0A0A);
  static const panel = Color(0xFF111111);
  static const elevated = Color(0xFF1A1A1A);
  static const ink = Color(0xFFFFFFFF);
  static const inkSoft = Color(0xFFE5E5E5);
  static const inkMuted = Color(0xFFB0B0B0);

  // Signature Accent (use sparingly)
  static const accent = Color(0xFFC6F36A);
  static const accentSoft = Color(0xFF1D2610);
  static const accentDeep = Color(0xFFC6F36A);

  // Route Colour System
  static const fastest = Color(0xFFFF4545);
  static const fastestSoft = Color(0xFF2B1313);
  static const safest = Color(0xFFC6F36A);
  static const safestSoft = Color(0xFF1D2610);
  static const routeAlt = Color(0xFF858585);
  static const routeInactive = Color(0xFF666666);

  // Lines & type
  static const line = Color(0xFF303030);
  static const lineStrong = Color(0xFF424242);
  static const text = ink;
  static const textMuted = Color(0xFFB0B0B0);
  static const textFaint = Color(0xFF777777);
  static const onDark = Color(0xFF000000);
  static const onDarkMuted = Color(0xFF666666);

  // Semantic
  static const danger = Color(0xFFFF4545);
  static const dangerSoft = Color(0xFF2B1313);
  // Keep supporting states inside the monochrome + lime + route-red palette.
  static const warning = Color(0xFFB0B0B0);
  static const warningSoft = Color(0xFF111111);
  static const info = Color(0xFFB0B0B0);
  static const infoSoft = Color(0xFF111111);
  static const success = Color(0xFFC6F36A);

  // Legacy aliases kept so older widgets keep compiling while they are
  // migrated to the new tokens.
  static const night = ink;
  static const surfaceHigh = canvas;
  static const primary = accent;
  static const primaryDim = accentDeep;
  static const safe = ink;
  static const moderate = warning;
  static const risky = danger;
  static const limited = textMuted;
}

class NwRadii {
  const NwRadii._();
  static const sheet = 30.0;
  static const card = 24.0;
  static const control = 16.0;
  static const chip = 999.0;
}

class NwText {
  const NwText._();

  static const display = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 28,
    height: 1.12,
    letterSpacing: -0.7,
    color: NwColors.text,
  );

  static const h1 = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 23,
    height: 1.16,
    letterSpacing: -0.5,
    color: NwColors.text,
  );

  static const h2 = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 18.5,
    height: 1.24,
    letterSpacing: -0.3,
    color: NwColors.text,
  );

  static const h3 = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 15.5,
    height: 1.28,
    letterSpacing: -0.15,
    color: NwColors.text,
  );

  static const body = TextStyle(
    fontFamily: 'Inter',
    fontSize: 14,
    height: 1.45,
    color: NwColors.text,
  );

  static const bodyMuted = TextStyle(
    fontFamily: 'Inter',
    fontSize: 13,
    height: 1.45,
    color: NwColors.textMuted,
  );

  static const small = TextStyle(
    fontFamily: 'Inter',
    fontSize: 11.5,
    height: 1.4,
    color: NwColors.textMuted,
  );

  static const label = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 12.5,
    letterSpacing: 0.1,
    color: NwColors.text,
  );

  static const eyebrow = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 10.5,
    letterSpacing: 1.4,
    color: NwColors.textMuted,
  );

  static const button = TextStyle(
    fontFamily: 'Inter',
    fontWeight: FontWeight.w600,
    fontSize: 14.5,
    letterSpacing: -0.1,
  );
}

class NwTheme {
  static ThemeData light() {
    final base = ThemeData.dark(useMaterial3: true);
    final scheme = ColorScheme.fromSeed(
      seedColor: NwColors.accent,
      brightness: Brightness.dark,
      primary: NwColors.ink,
      onPrimary: NwColors.onDark,
      secondary: NwColors.accent,
      onSecondary: NwColors.onDark,
      surface: NwColors.surface,
      onSurface: NwColors.ink,
      outline: NwColors.lineStrong,
      error: NwColors.danger,
    );

    return base.copyWith(
      scaffoldBackgroundColor: NwColors.canvas,
      colorScheme: scheme,
      canvasColor: NwColors.canvas,
      splashFactory: InkSparkle.splashFactory,
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        foregroundColor: NwColors.ink,
        titleTextStyle: NwText.h2,
        iconTheme: IconThemeData(color: NwColors.ink, size: 21),
      ),
      cardTheme: CardThemeData(
        color: NwColors.panel,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(NwRadii.card),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: NwColors.panel,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
        hintStyle: const TextStyle(
          fontFamily: 'Inter',
          color: NwColors.textFaint,
          fontSize: 14,
        ),
        labelStyle: const TextStyle(
          fontFamily: 'Inter',
          color: NwColors.textMuted,
          fontSize: 13,
        ),
        prefixIconColor: NwColors.textMuted,
        suffixIconColor: NwColors.textMuted,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(NwRadii.control),
          borderSide: const BorderSide(color: NwColors.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(NwRadii.control),
          borderSide: const BorderSide(color: NwColors.line),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(NwRadii.control),
          borderSide: const BorderSide(color: NwColors.ink, width: 1.4),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(NwRadii.control),
          borderSide: const BorderSide(color: NwColors.danger, width: 1.2),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(NwRadii.control),
          borderSide: const BorderSide(color: NwColors.danger, width: 1.4),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: NwColors.ink,
          foregroundColor: NwColors.onDark,
          disabledBackgroundColor: NwColors.lineStrong,
          disabledForegroundColor: NwColors.textFaint,
          elevation: 0,
          minimumSize: const Size.fromHeight(54),
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(NwRadii.control),
          ),
          textStyle: NwText.button,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: NwColors.ink,
          minimumSize: const Size.fromHeight(50),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
          side: const BorderSide(color: NwColors.lineStrong),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(NwRadii.control),
          ),
          textStyle: NwText.button,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: NwColors.ink,
          textStyle: NwText.label,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: NwColors.panel,
        selectedColor: NwColors.ink,
        disabledColor: NwColors.line,
        surfaceTintColor: Colors.transparent,
        labelStyle: const TextStyle(
          fontFamily: 'Inter',
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
          color: NwColors.ink,
        ),
        secondaryLabelStyle: const TextStyle(
          fontFamily: 'Inter',
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
          color: NwColors.onDark,
        ),
        side: const BorderSide(color: NwColors.line),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(NwRadii.chip),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        showCheckmark: false,
      ),
      sliderTheme: SliderThemeData(
        activeTrackColor: NwColors.ink,
        inactiveTrackColor: NwColors.line,
        thumbColor: NwColors.accent,
        overlayColor: NwColors.accent.withValues(alpha: 0.18),
        trackHeight: 5,
        thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 9),
        overlayShape: const RoundSliderOverlayShape(overlayRadius: 20),
        valueIndicatorColor: NwColors.ink,
        valueIndicatorTextStyle: const TextStyle(
          fontFamily: 'Inter',
          fontWeight: FontWeight.w600,
          color: NwColors.onDark,
        ),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? NwColors.accent
              : NwColors.panel,
        ),
        trackColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? NwColors.ink
              : NwColors.lineStrong,
        ),
        trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
      ),
      dividerTheme: const DividerThemeData(
        color: NwColors.line,
        thickness: 1,
        space: 1,
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: NwColors.surface,
        surfaceTintColor: Colors.transparent,
        modalBackgroundColor: NwColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius:
              BorderRadius.vertical(top: Radius.circular(NwRadii.sheet)),
        ),
        showDragHandle: false,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: NwColors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(NwRadii.card),
        ),
        titleTextStyle: NwText.h2,
        contentTextStyle: NwText.body,
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: NwColors.ink,
        contentTextStyle: const TextStyle(
          fontFamily: 'Inter',
          color: NwColors.onDark,
          fontSize: 13,
        ),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
        ),
        insetPadding: const EdgeInsets.all(16),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(
        color: NwColors.ink,
        linearTrackColor: NwColors.line,
        circularTrackColor: NwColors.line,
      ),
      textTheme: base.textTheme
          .apply(
            fontFamily: 'Inter',
            bodyColor: NwColors.text,
            displayColor: NwColors.text,
          )
          .copyWith(
            headlineLarge: NwText.display,
            headlineMedium: NwText.h1,
            headlineSmall: NwText.h2,
            titleLarge: NwText.h2,
            titleMedium: NwText.h3,
            bodyLarge: NwText.body,
            bodyMedium: NwText.bodyMuted,
            labelLarge: NwText.button,
            labelMedium: NwText.label,
            labelSmall: NwText.small,
          ),
    );
  }

  // Backwards-compatible entry point used by app.dart.
  static ThemeData dark() => light();

  /// Colour used for score bars and safety indicators. Always paired with a word.
  static Color scoreColor(int score) {
    if (score >= 70) return NwColors.accent;
    if (score >= 45) return NwColors.ink;
    return NwColors.textMuted;
  }

  static Color scoreSoft(int score) {
    if (score >= 70) return NwColors.accentSoft;
    return NwColors.panel;
  }

  static String scoreWord(int score) {
    if (score >= 70) return 'good';
    if (score >= 45) return 'moderate';
    return 'low';
  }

  static String scoreLabel(int score) {
    if (score >= 70) return 'Comfortable';
    if (score >= 45) return 'Moderate';
    return 'Limited data';
  }

  static Color confidenceColor(double confidence) {
    if (confidence >= 0.6) return NwColors.ink;
    return NwColors.textMuted;
  }
}
