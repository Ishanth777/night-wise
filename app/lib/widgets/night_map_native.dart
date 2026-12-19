import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:maplibre_gl/maplibre_gl.dart';

import '../core/models/models.dart';
import '../core/theme/theme.dart';
import '../core/utils/geo.dart';
import '../core/utils/route_classification.dart';
import 'map_navigation.dart';

/// MapLibre wrapper. Uses the bundled night raster style (OSM tiles for the
/// MVP; self-hosted vector tiles are the production upgrade in plan §5.3).
/// Route lines and markers are drawn as runtime annotations so no style
/// surgery is needed when the style changes.
class NightMap extends StatefulWidget {
  const NightMap({
    super.key,
    required this.center,
    this.zoom = 14.5,
    this.routes = const [],
    this.highlightedRouteId,
    this.origin,
    this.lightPoints = const [],
    this.destination,
    this.current,
    this.onTap,
    this.follow = false,
    this.navigation,
  });

  final LatLngPoint center;
  final double zoom;
  final List<RouteOption> routes;
  final String? highlightedRouteId;
  final LatLngPoint? origin;
  final List<LatLngPoint> lightPoints;
  final LatLngPoint? destination;
  final LatLngPoint? current;
  final ValueChanged<LatLngPoint>? onTap;

  /// Keeps the camera on [current] as it updates (navigation mode).
  final bool follow;
  final MapNavigation? navigation;

  @override
  State<NightMap> createState() => NightMapState();
}

class NightMapState extends State<NightMap> {
  MapLibreMapController? _controller;
  String? _style;
  bool _styleReady = false;
  bool _painting = false;
  bool _paintAgain = false;
  Offset? _pointerStart;
  bool _navigationReady = false;
  bool _lightLayerReady = false;

  Future<void> _followCamera() async {
    final controller = _controller;
    if (controller == null || !_styleReady || !mounted) return;
    final nav = widget.navigation;
    if (nav != null) {
      await controller.updateContentInsets(nav.padding);
      if (!mounted || !widget.follow) return;
    }
    final target = widget.current ?? widget.center;
    await controller.animateCamera(
        CameraUpdate.newCameraPosition(CameraPosition(
          target: LatLng(target.lat, target.lng),
          zoom: nav == null
              ? widget.zoom
              : (controller.cameraPosition?.zoom ?? widget.zoom),
          bearing: nav?.bearing ?? 0,
          tilt: nav == null ? 0 : 40,
        )),
        duration: const Duration(milliseconds: 700));
  }

  @override
  void initState() {
    super.initState();
    rootBundle.loadString('assets/maplibre/night_style.json').then((value) {
      if (mounted) setState(() => _style = value);
    }).catchError((Object _) {
      if (mounted) setState(() => _style = null);
    });
  }

  @override
  void didUpdateWidget(covariant NightMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_styleReady || _controller == null) return;
    _paint();
    if (widget.follow &&
        (widget.current != oldWidget.current ||
            !oldWidget.follow ||
            widget.navigation?.recenterToken !=
                oldWidget.navigation?.recenterToken)) {
      _followCamera();
    } else if (widget.navigation == null &&
        !widget.follow &&
        widget.center != oldWidget.center) {
      _controller!.animateCamera(
        CameraUpdate.newLatLngZoom(
          LatLng(widget.center.lat, widget.center.lng),
          widget.zoom,
        ),
      );
    }
  }

  Future<void> _paint() async {
    if (_painting) {
      _paintAgain = true;
      return;
    }
    _painting = true;
    try {
      do {
        _paintAgain = false;
        await _paintFrame();
      } while (_paintAgain && mounted);
    } finally {
      _painting = false;
    }
  }

  Map<String, dynamic> get _puckData => {
        'type': 'FeatureCollection',
        'features': [
          if (widget.current != null)
            {
              'type': 'Feature',
              'properties': {'bearing': widget.navigation!.bearing},
              'geometry': {
                'type': 'Point',
                'coordinates': [widget.current!.lng, widget.current!.lat]
              }
            },
        ],
      };

  Map<String, dynamic> get _remainingRouteData => {
        'type': 'FeatureCollection',
        'features': [
          for (final route in widget.routes)
            if (route.coordinates.length >= 2)
              {
                'type': 'Feature',
                'properties': <String, dynamic>{},
                'geometry': {
                  'type': 'LineString',
                  'coordinates': route.coordinates
                }
              },
        ],
      };

  Future<void> _prepareNavigation() async {
    final controller = _controller!;
    final selectedRoute = widget.routes.isEmpty ? null : widget.routes.first;
    final selectedRouteColor = selectedRoute?.label == 'fastest'
        ? '#FF4545'
        : selectedRoute?.label == 'safest'
            ? '#C6F36A'
            : '#FFFFFF';
    await controller.addGeoJsonSource(
        'nw-remaining-route', _remainingRouteData);
    await controller.addLineLayer(
        'nw-remaining-route',
        'nw-remaining-casing',
        const LineLayerProperties(
            lineColor: '#FFFFFF',
            lineWidth: 12,
            lineJoin: 'round',
            lineCap: 'round'),
        enableInteraction: false);
    await controller.addLineLayer(
        'nw-remaining-route',
        'nw-remaining-line',
        LineLayerProperties(
            lineColor: selectedRouteColor,
            lineWidth: 7,
            lineJoin: 'round',
            lineCap: 'round'),
        enableInteraction: false);
    if (widget.destination != null) {
      await controller.addCircle(CircleOptions(
          geometry: LatLng(widget.destination!.lat, widget.destination!.lng),
          circleRadius: 8,
          circleColor: '#121410',
          circleStrokeWidth: 3,
          circleStrokeColor: '#FFFFFF'));
    }
    // A real style-layer marker, anchored to a GPS coordinate. Rotates in
    // map space, so the arrow stays correct when the camera changes bearing.
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    final arrow = Path()
      ..moveTo(48, 8)
      ..lineTo(79, 81)
      ..lineTo(48, 65)
      ..lineTo(17, 81)
      ..close();
    canvas.drawShadow(arrow, Colors.black, 6, false);
    canvas.drawPath(
        arrow,
        Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 9
          ..strokeJoin = StrokeJoin.round);
    canvas.drawPath(arrow, Paint()..color = NwColors.accent);
    final picture = recorder.endRecording();
    final bitmap = await picture.toImage(96, 96);
    final bytes = await bitmap.toByteData(format: ui.ImageByteFormat.png);
    await controller.addImage(
        'nw-gps-arrow', bytes!.buffer.asUint8List(), false, 2);
    bitmap.dispose();
    picture.dispose();
    await controller.addGeoJsonSource('nw-gps', _puckData);
    await controller.addSymbolLayer(
        'nw-gps',
        'nw-gps-arrow-layer',
        const SymbolLayerProperties(
            iconImage: 'nw-gps-arrow',
            iconSize: 1.0,
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
            iconRotate: ['get', 'bearing'],
            iconRotationAlignment: 'map',
            iconPitchAlignment: 'viewport'),
        enableInteraction: false);
    _navigationReady = true;
  }

  Future<void> _paintFrame() async {
    final controller = _controller;
    if (controller == null || !_styleReady) return;
    if (widget.navigation != null) {
      if (!_navigationReady) await _prepareNavigation();
      if (!mounted) return;
      await controller.setGeoJsonSource(
          'nw-remaining-route', _remainingRouteData);
      await controller.setGeoJsonSource('nw-gps', _puckData);
      return;
    }
    final lights = <String,dynamic>{'type':'FeatureCollection', 'features': [
      for (final p in widget.lightPoints) {'type':'Feature', 'properties':<String,dynamic>{},
        'geometry':{'type':'Point','coordinates':[p.lng,p.lat]}}
    ]};
    if (!_lightLayerReady && widget.lightPoints.isNotEmpty) {
      await controller.addGeoJsonSource('nw-light-points', lights);
      await controller.addCircleLayer('nw-light-points','nw-light-layer',
        const CircleLayerProperties(circleRadius:5, circleColor:'#FFFFFF',
          circleStrokeColor:'#111111', circleStrokeWidth:2), enableInteraction:false);
      _lightLayerReady = true;
    } else if (_lightLayerReady) {
      await controller.setGeoJsonSource('nw-light-points', lights);
    }
    await controller.clearLines();
    await controller.clearCircles();

    final ordered = [...widget.routes];
    if (widget.highlightedRouteId != null) {
      ordered.sort((a, b) {
        if (a.routeId == widget.highlightedRouteId) return 1;
        if (b.routeId == widget.highlightedRouteId) return -1;
        return 0;
      });
    }

    final roles = classifyRoutes(widget.routes);
    for (final route in ordered) {
      final geometry = route.coordinates
          .map((c) => LatLng(c[1], c[0]))
          .toList(growable: false);
      if (geometry.length < 2) continue;
      final highlighted = widget.highlightedRouteId == null ||
          route.routeId == widget.highlightedRouteId;
      final colorHex = roles[route.routeId]?.polylineHex ?? '#858585';
      await controller.addLine(
        LineOptions(
          geometry: geometry,
          lineColor: highlighted ? '#FFFFFF' : '#000000',
          lineWidth: highlighted ? 10 : 6.5,
          lineOpacity: highlighted ? 0.92 : 0.7,
          lineJoin: 'round',
        ),
      );
      if (highlighted && route.segments.isNotEmpty) {
        var drawnSegment = false;
        for (final seg in route.segments) {
          final slice = Geo.slicePolyline(
            route.coordinates,
            seg.startM.toDouble(),
            seg.endM.toDouble(),
          );
          if (slice.length < 2) continue;
          drawnSegment = true;
          await controller.addLine(
            LineOptions(
              geometry:
                  slice.map((c) => LatLng(c[1], c[0])).toList(growable: false),
              lineColor: seg.assessmentAvailable
                  ? Geo.safetyHexColor(seg.score)
                  : '#666666',
              lineWidth: 6.5,
              lineOpacity: 1,
              lineJoin: 'round',
            ),
          );
        }
        if (!drawnSegment) {
          await controller.addLine(
            LineOptions(
              geometry: geometry,
              lineColor: colorHex,
              lineWidth: 6.5,
              lineOpacity: 1,
              lineJoin: 'round',
            ),
          );
        }
      } else {
        await controller.addLine(
          LineOptions(
            geometry: geometry,
            lineColor: colorHex,
            lineWidth: highlighted ? 6.5 : 4,
            lineOpacity: highlighted ? 1 : 0.85,
            lineJoin: 'round',
          ),
        );
      }
    }

    if (widget.origin != null) {
      await controller.addCircle(
        CircleOptions(
          geometry: LatLng(widget.origin!.lat, widget.origin!.lng),
          circleRadius: 7,
          circleColor: '#C8F25B',
          circleStrokeWidth: 3,
          circleStrokeColor: '#121410',
        ),
      );
    }
    if (widget.destination != null) {
      await controller.addCircle(
        CircleOptions(
          geometry: LatLng(widget.destination!.lat, widget.destination!.lng),
          circleRadius: 8,
          circleColor: '#121410',
          circleStrokeWidth: 3,
          circleStrokeColor: '#F8F8F3',
        ),
      );
    }
    if (widget.current != null) {
      await controller.addCircle(
        CircleOptions(
          geometry: LatLng(widget.current!.lat, widget.current!.lng),
          circleRadius: 7,
          circleColor: '#C8F25B',
          circleStrokeWidth: 3,
          circleStrokeColor: '#121410',
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final style = _style;
    if (style == null) {
      return const ColoredBox(
        color: NwColors.canvas,
        child: Center(
          child: CircularProgressIndicator(color: NwColors.ink),
        ),
      );
    }
    return Listener(
      onPointerDown: (event) => _pointerStart = event.localPosition,
      onPointerMove: (event) {
        if (_pointerStart != null &&
            (event.localPosition - _pointerStart!).distance > 8) {
          widget.navigation?.onPan();
          _pointerStart = null;
        }
      },
      onPointerUp: (_) => _pointerStart = null,
      child: MapLibreMap(
        styleString: style,
        initialCameraPosition: CameraPosition(
          target: LatLng(widget.center.lat, widget.center.lng),
          zoom: widget.zoom,
          bearing: widget.navigation?.bearing ?? 0,
          tilt: widget.navigation == null ? 0 : 40,
        ),
        onMapCreated: (controller) {
          _controller = controller;
        },
        onStyleLoadedCallback: () {
          _styleReady = true;
          _paint();
          if (widget.navigation != null) _followCamera();
        },
        onMapClick: widget.onTap == null
            ? null
            : (point, latLng) =>
                widget.onTap!(LatLngPoint(latLng.latitude, latLng.longitude)),
        trackCameraPosition: true,
        compassEnabled: false,
        rotateGesturesEnabled: widget.navigation != null,
        tiltGesturesEnabled: widget.navigation != null,
        attributionButtonPosition: AttributionButtonPosition.bottomRight,
      ),
    );
  }
}
