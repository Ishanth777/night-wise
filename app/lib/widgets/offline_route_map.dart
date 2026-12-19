import 'package:flutter/material.dart';
import '../core/models/models.dart';
import '../core/theme/theme.dart';

/// Local route schematic that works without map tiles.
class OfflineRouteMap extends StatelessWidget {
  const OfflineRouteMap({super.key, required this.coordinates, this.current});
  final List<List<double>> coordinates;
  final LatLngPoint? current;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Offline route schematic',
    child: CustomPaint(painter: _RoutePainter(coordinates, current), size: Size.infinite),
  );
}

class _RoutePainter extends CustomPainter {
  _RoutePainter(this.points, this.current);
  final List<List<double>> points;
  final LatLngPoint? current;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawColor(NwColors.canvas, BlendMode.src);
    if (points.length < 2 || size.width < 50 || size.height < 50) return;
    final xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    final minX = xs.reduce((a, b) => a < b ? a : b);
    final maxX = xs.reduce((a, b) => a > b ? a : b);
    final minY = ys.reduce((a, b) => a < b ? a : b);
    final maxY = ys.reduce((a, b) => a > b ? a : b);
    final sx = (size.width - 48) / (maxX - minX + 0.000001);
    final sy = (size.height - 48) / (maxY - minY + 0.000001);
    final scale = sx < sy ? sx : sy;
    Offset project(double x, double y) => Offset(
      size.width / 2 + (x - (minX + maxX) / 2) * scale,
      size.height / 2 - (y - (minY + maxY) / 2) * scale,
    );
    final path = Path();
    for (var i = 0; i < points.length; i++) {
      final p = project(points[i][0], points[i][1]);
      if (i == 0) { path.moveTo(p.dx, p.dy); } else { path.lineTo(p.dx, p.dy); }
    }
    canvas.drawPath(path, Paint()..color = NwColors.accent..style = PaintingStyle.stroke
      ..strokeWidth = 4..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round);
    canvas.drawCircle(project(points.last[0], points.last[1]), 7, Paint()..color = NwColors.accent);
    if (current != null) canvas.drawCircle(project(current!.lng, current!.lat), 8, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(_RoutePainter oldDelegate) => true;
}
