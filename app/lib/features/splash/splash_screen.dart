import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../providers/app_providers.dart';

class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key});

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..forward();

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _bootstrap() async {
    final started = DateTime.now();
    await ref.read(authControllerProvider.notifier).restore();
    // Keep the opening mark on screen long enough to read, as in the reference.
    final elapsed = DateTime.now().difference(started).inMilliseconds;
    if (elapsed < 1800) {
      await Future<void>.delayed(Duration(milliseconds: 1800 - elapsed));
    }
    if (!mounted) return;
    final session = ref.read(authControllerProvider).valueOrNull;
    if (session == null) {
      context.go('/onboarding');
    } else {
      context.go('/home');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF08090B),
      body: LayoutBuilder(
        builder: (context, constraints) => Stack(
          children: [
            Positioned.fill(
              child: CustomPaint(
                painter: _NightCityPainter(),
                size: Size(constraints.maxWidth, constraints.maxHeight),
              ),
            ),
            Center(
              child: FadeTransition(
                opacity: CurvedAnimation(parent: _controller, curve: Curves.easeOut),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const _Crescent(size: 78),
                    const SizedBox(height: 38),
                    const Text(
                      'NightWise',
                      style: TextStyle(
                        fontFamily: 'Inter', fontSize: 36,
                        fontWeight: FontWeight.w700, letterSpacing: -1.4,
                        color: Colors.white,
                      ),
                    ),
                    const SizedBox(height: 18),
                    const Text(
                      'Compare night routes',
                      style: TextStyle(fontFamily: 'Inter', fontSize: 17,
                        color: Color(0xFF9A9A9F)),
                    ),
                    const SizedBox(height: 32),
                    const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.location_on_outlined,
                            color: Color(0xFF9A9A9F), size: 19),
                        SizedBox(width: 8),
                        Text('Bengaluru', style: TextStyle(fontFamily: 'Inter',
                            fontSize: 14, color: Color(0xFF9A9A9F))),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Crescent extends StatelessWidget {
  const _Crescent({required this.size});
  final double size;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: size,
        height: size,
        child: CustomPaint(painter: _CrescentPainter()),
      );
}

class _CrescentPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final r = size.width * .43;
    final center = Offset(size.width / 2, size.height / 2);
    canvas.drawCircle(center, r, Paint()..color = Colors.white);
    canvas.drawCircle(Offset(center.dx + r * .48, center.dy - r * .18),
        r * .88, Paint()..color = const Color(0xFF08090B));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _NightCityPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final h = size.height;
    final w = size.width;
    final glow = Paint()
      ..shader = RadialGradient(colors: [
        const Color(0xFF3C3C42).withValues(alpha: .28),
        const Color(0xFF08090B).withValues(alpha: 0),
      ]).createShader(Rect.fromLTWH(0, h * .58, w, h * .42));
    canvas.drawRect(Offset(0, h * .52) & Size(w, h * .48), glow);

    final rng = _CityRandom(42);
    final baseY = h * .93;
    var x = -4.0;
    while (x < w + 4) {
      final bw = 18 + rng.next() * (w * .12);
      final bh = h * (.055 + rng.next() * .16);
      final rect = Rect.fromLTWH(x, baseY - bh, bw, bh + h * .1);
      canvas.drawRect(rect, Paint()..color = const Color(0xFF151619).withValues(alpha: .78));
      final windows = Paint()..color = const Color(0xFFD6D3C7).withValues(alpha: .34);
      for (var wy = rect.top + 10; wy < baseY - 4; wy += 17) {
        for (var wx = x + 7; wx < x + bw - 4; wx += 13) {
          if (rng.next() > .48) canvas.drawRect(Rect.fromLTWH(wx, wy, 3, 5), windows);
        }
      }
      x += bw - 2;
    }
    final tree = Paint()..color = const Color(0xFF090A0C);
    for (var i = 0; i < 26; i++) {
      final tx = w * i / 25;
      final th = h * (.025 + rng.next() * .055);
      canvas.drawCircle(Offset(tx, baseY - th * .35), th * .62, tree);
      canvas.drawRect(Rect.fromLTWH(tx - 2, baseY - th * .25, 4, th), tree);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _CityRandom {
  _CityRandom(this._state);
  int _state;
  double next() {
    _state = (1103515245 * _state + 12345) & 0x7fffffff;
    return _state / 0x7fffffff;
  }
}
