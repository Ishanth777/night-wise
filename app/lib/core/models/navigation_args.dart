import 'models.dart';

class NavigationArgs {
  const NavigationArgs({
    required this.route,
    required this.origin,
    required this.destination,
    required this.mode,
    this.completed = true,
    this.offline = false,
  });
  final RouteOption route;
  final LatLngPoint origin;
  final LatLngPoint destination;
  final String mode;
  final bool completed;
  final bool offline;
}
