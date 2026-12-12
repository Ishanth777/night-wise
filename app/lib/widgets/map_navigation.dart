import 'package:flutter/widgets.dart';

/// Shared camera/marker settings used only by active trip navigation.
class MapNavigation {
  const MapNavigation(
      {required this.bearing,
      required this.recenterToken,
      required this.padding,
      required this.onPan});

  final double bearing;
  final int recenterToken;
  final EdgeInsets padding;
  final VoidCallback onPan;
}
