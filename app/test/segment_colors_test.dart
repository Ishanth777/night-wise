import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/utils/geo.dart';

void main() {
  test('route segment colors match the map legend thresholds', () {
    expect(Geo.safetyHexColor(75), '#22C55E');
    expect(Geo.safetyHexColor(55), '#FACC15');
    expect(Geo.safetyHexColor(40), '#FB923C');
    expect(Geo.safetyHexColor(39), '#FF5B5B');
  });
}
