import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:geolocator/geolocator.dart';

import '../../core/models/models.dart';
import '../../core/models/navigation_args.dart';
import '../../core/services/voice_guidance.dart';
import '../../core/services/journey_sharing.dart';
import '../../data/routes/route_repository.dart';
import '../../data/offline/offline_trip_store.dart';
import '../../core/theme/theme.dart';
import '../../core/utils/geo.dart';
import '../../core/utils/navigation_progress.dart';
import '../../core/utils/warnings.dart';
import '../../providers/app_providers.dart';
import '../../widgets/night_map.dart';
import '../../widgets/offline_route_map.dart';
import '../../widgets/map_navigation.dart';
import '../../widgets/nw_kit.dart';
import '../../widgets/score_badge.dart';

export '../../core/models/navigation_args.dart';

class NavigationScreen extends ConsumerStatefulWidget {
  const NavigationScreen({super.key, required this.args});

  final NavigationArgs args;

  @override
  ConsumerState<NavigationScreen> createState() => _NavigationScreenState();
}

class _NavigationScreenState extends ConsumerState<NavigationScreen> {
  StreamSubscription<Position>? _subscription;
  Timer? _fixTimer;
  late final NavigationProgress _progress;
  DateTime? _lastFix;
  LatLngPoint? _live;
  bool _gpsUnavailable = false;
  String? _gpsMessage;
  bool _gpsError = false;
  bool _following = true;
  int _recenterVersion = 0;
  final _voice = VoiceGuidance();
  bool _voiceEnabled = false;
  late final JourneySharing _sharing;
  LatLngPoint? _rawFix;
  DateTime? _rawFixAt;
  bool _replanning = false;
  bool _reassessment = false;
  bool _checkingRoute = false;
  DateTime _lastChecked = DateTime.now();
  String? _routeNotice;

  @override
  void initState() {
    super.initState();
    _sharing = JourneySharing(ref.read(apiClientProvider))..addListener(_shareChanged);
    _progress = NavigationProgress(widget.args.route.coordinates,
        driving: widget.args.mode != 'walk', allowInitialSnap: widget.args.offline);
    _startGps();
    _fixTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (!mounted || _gpsError) return;
      if (_sharing.active) setState(() {});
      if (_reassessment && !widget.args.offline && _rawFix != null &&
          DateTime.now().difference(_lastChecked).inMinutes >= 5) {
        unawaited(_checkConditions());
      }
      if (_lastFix == null ||
          DateTime.now().difference(_lastFix!).inSeconds > 15) {
        setState(() {
          _gpsUnavailable = true;
          _gpsMessage =
              'Waiting for accurate GPS. Move near a window or outdoors.';
        });
      }
    });
  }

  Future<void> _startGps() async {
    await _subscription?.cancel();
    if (!mounted) return;
    setState(() {
      _gpsUnavailable = true;
      _gpsMessage = null;
      _gpsError = false;
    });
    _subscription = ref.read(locationServiceProvider).navigationFixes().listen(
      (fix) {
        if (!mounted) return;
        final accepted = _progress.update(
            point: LatLngPoint(fix.latitude, fix.longitude),
            accuracy: fix.accuracy,
            timestamp: fix.timestamp,
            now: DateTime.now(),
            heading: fix.heading,
            speed: fix.speed);
        if (!accepted) return;
        _rawFix = LatLngPoint(fix.latitude, fix.longitude);
        _rawFixAt = fix.timestamp;
        if (_sharing.active) unawaited(_sharing.update(_rawFix!).catchError((Object _) {}));
        if (_voiceEnabled && !_progress.offRoute) {
          unawaited(_voice.update(widget.args.route, _progress.travelledM));
        }
        setState(() {
          _lastFix = fix.timestamp;
          _live = _progress.position;
          _gpsUnavailable = false;
          _gpsError = false;
          _gpsMessage = null;
        });
      },
      onError: (Object error) {
        if (!mounted) return;
        setState(() {
          _gpsUnavailable = true;
          _gpsError = true;
          _gpsMessage = error is StateError
              ? error.message.toString()
              : 'GPS unavailable. Check location permission and try again.';
        });
      },
      cancelOnError: false,
    );
  }

  @override
  void dispose() {
    _subscription?.cancel();
    _fixTimer?.cancel();
    _sharing.removeListener(_shareChanged);
    unawaited(_sharing.stop().catchError((Object _) {}));
    unawaited(_voice.stop());
    super.dispose();
  }

  void _shareChanged() { if (mounted) setState(() {}); }

  Future<void> _sharingPanel() async {
    await showModalBottomSheet<void>(
      context: context, backgroundColor: NwColors.panel, isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(builder: (context, refresh) {
        final fresh = _rawFix != null && _rawFixAt != null &&
            DateTime.now().difference(_rawFixAt!).inSeconds < 20;
        Future<void> action(Future<void> Function() fn) async {
          try { await fn(); } catch (_) {
            if (mounted) ScaffoldMessenger.of(this.context).showSnackBar(
              const SnackBar(content: Text('Sharing request failed. Check your connection.')));
          }
          if (sheetContext.mounted) refresh(() {});
        }
        return SafeArea(child: Padding(padding: const EdgeInsets.all(20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Trusted journey sharing', style: NwText.h2),
            const SizedBox(height: 12),
            Text(_sharing.active
              ? 'Sharing your latest location until ${_sharing.expires!.toLocal().toString().substring(0,16)}. '
                '${_sharing.overdue ? "Check-in overdue." : "Check in by ${_sharing.nextCheckin!.toLocal().toString().substring(0,16)}."}'
              : 'Share your latest GPS location for 60 minutes. Anyone with the link can view it. Check-ins are every 15 minutes.',
              style: NwText.small),
            const SizedBox(height: 12),
            if (_sharing.active) ...[
              ElevatedButton(onPressed: () => action(() async {
                await _sharing.copyLink();
                if (mounted) ScaffoldMessenger.of(this.context).showSnackBar(const SnackBar(content: Text('Link copied. Send it to a trusted contact.')));
              }), child: const Text('Copy link')),
              TextButton(onPressed: fresh ? () => action(() => _sharing.update(_rawFix!, checkin:true)) : null, child: const Text('Check in')),
              TextButton(onPressed: () => action(_sharing.stop), child: const Text('Stop sharing')),
            ] else
              ElevatedButton(onPressed: fresh ? () => action(() => _configureSharing()) : null,
                child: Text(fresh ? 'Start sharing' : 'Waiting for a fresh GPS fix')),
            if (!fresh && !_sharing.active)
              TextButton(onPressed: () async {
                await _startGps();
                await Future<void>.delayed(const Duration(seconds: 2));
                if (sheetContext.mounted) refresh(() {});
              }, child: const Text('Retry GPS')),
          ])));
      }),
    );
  }

  Future<void> _configureSharing() async {
    var alerts = false;
    try {
      final health = await ref.read(apiClientProvider).get('/health');
      alerts = health is Map && health['capabilities'] is List &&
          (health['capabilities'] as List).contains('checkin-alerts');
    } catch (_) { /* Sharing can still be attempted without alerts. */ }
    if (!mounted) return;
    final options = await showDialog<({int minutes, int interval, String? email})>(
      context: context, builder: (_) => _ShareSetup(alertsAvailable: alerts));
    if (options == null || !mounted) return;
    final latest = _rawFix;
    if (latest == null || _rawFixAt == null ||
        DateTime.now().difference(_rawFixAt!).inSeconds >= 20) {
      throw StateError('A fresh GPS fix is required');
    }
    await _sharing.start(latest, minutes:options.minutes, checkinMinutes:options.interval,
      contactEmail:options.email);
    if (!mounted) await _sharing.stop();
  }

  bool _sameCorridor(List<List<double>> a, List<List<double>> b) {
    if (a.length < 2 || b.length < 2) return false;
    var hits = 0, count = 0;
    final stride = (a.length / 40).ceil().clamp(1, a.length);
    for (var i=0; i<a.length; i+=stride) {
      final p=a[i]; var near=false;
      for (var j=1;j<b.length;j++) {
        final x=b[j-1], y=b[j];
        final scale=math.cos(p[1]*math.pi/180);
        final dx=(y[0]-x[0])*scale, dy=y[1]-x[1];
        final t=(((p[0]-x[0])*scale*dx+(p[1]-x[1])*dy)/(dx*dx+dy*dy+1e-20)).clamp(0.0,1.0);
        if (Geo.distanceM(p[1],p[0],x[1]+t*dy,x[0]+t*(y[0]-x[0])) < 40) { near=true; break; }
      }
      count++; if (near) hits++;
    }
    return count > 0 && hits/count >= 0.75;
  }

  Future<void> _checkConditions() async {
    if (_checkingRoute || _rawFix == null) return;
    _checkingRoute = true;
    _lastChecked = DateTime.now();
    try {
      final request = RecommendationRequest(origin:_rawFix!, destination:widget.args.destination,
        mode:widget.args.mode, departureTime:DateTime.now(),
        avoidSteps:ref.read(profileProvider).valueOrNull?.settings.avoidSteps ?? false,
        priorities:ref.read(routePrioritiesProvider));
      final result = await ref.read(routeRepositoryProvider).recommend(request);
      if (!mounted || !_reassessment) return;
      final same = result.routes.where((r) => _sameCorridor(_progress.remainingCoordinates, r.coordinates));
      if (same.isEmpty || (same.first.summary.assessmentAvailable &&
          same.first.summary.safetyScore + 8 < widget.args.route.summary.safetyScore)) {
        setState(() => _routeNotice = 'Updated route evidence differs. Compare current options.');
      } else {
        setState(() => _routeNotice = null);
      }
    } catch (_) { /* Keep current route when the network is unavailable. */ }
    finally { _checkingRoute = false; }
  }

  Future<void> _replan() async {
    final point = _rawFix;
    if (point == null || _replanning || widget.args.offline) return;
    setState(() => _replanning = true);
    try {
      final request = RecommendationRequest(origin:point, destination:widget.args.destination,
        mode:widget.args.mode, departureTime:DateTime.now().add(const Duration(minutes: 1)),
        avoidSteps: ref.read(profileProvider).valueOrNull?.settings.avoidSteps ?? false,
        priorities:ref.read(routePrioritiesProvider));
      ref.read(recommendationRequestProvider.notifier).state = request;
      ref.invalidate(recommendationProvider);
      if (_sharing.active) {
        try { await _sharing.stop(); } catch (_) {
          if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Could not stop sharing. Retry in sharing settings.')));
          return;
        }
      }
      if (mounted) await context.push('/routes');
    } finally { if (mounted) setState(() => _replanning = false); }
  }

  Future<void> _saveOffline() async {
    final user = ref.read(authControllerProvider).valueOrNull?.userId;
    if (user == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Save trip offline?'),
        content: const Text('Save this route and its directions securely on this device for 24 hours. It replaces any previous offline trip.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Save')),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await const OfflineTripStore().save(user, widget.args);
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Trip saved. Resume it from Account.')));
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not save the offline trip.')));
    }
  }

  Future<void> _stopSharingBeforeExit() async {
    if (!_sharing.active) return;
    try {
      await _sharing.stop();
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
        content: Text('Could not revoke the link. It will expire automatically.')));
    }
  }

  Future<void> _endTrip() async {
    if (widget.args.offline) {
      final end = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('End offline navigation?'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('End trip')),
          ],
        ),
      );
      if (end == true && mounted) context.go('/home');
      return;
    }
    if (!_gpsUnavailable && _progress.arrived) {
      await _stopSharingBeforeExit();
      if (mounted) context.go('/journey-complete', extra: widget.args);
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('End navigation?'),
        content: const Text(
          'Your route stays available until you pick a new destination.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Keep going'),
          ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('End trip'),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      await _stopSharingBeforeExit();
      if (!mounted) return;
      context.go('/journey-complete',
          extra: NavigationArgs(
            route: widget.args.route,
            origin: widget.args.origin,
            destination: widget.args.destination,
            mode: widget.args.mode,
            completed: false,
          ));
    }
  }

  @override
  Widget build(BuildContext context) {
    final args = widget.args;
    final route = args.route;
    final current = _live ?? args.origin;
    final geometryTotal = _progress.totalM;
    final total =
        geometryTotal > 0 ? geometryTotal : route.summary.distanceM.toDouble();
    final remaining = _progress.remainingM.clamp(0.0, total);
    final progress = total <= 0 ? 0.0 : (1 - remaining / total).clamp(0.0, 1.0);
    final etaSeconds =
        (route.summary.durationS * (remaining / (total <= 0 ? 1 : total)))
            .round();
    final bearing = _progress.bearing;
    final arrived = !_gpsUnavailable && _progress.arrived;
    final visibleRoute = RouteOption(
        routeId: route.routeId,
        label: route.label,
        summary: route.summary,
        coordinates: _progress.remainingCoordinates,
        indicators: route.indicators,
        segments: route.segments,
        warnings: route.warnings,
        streetlightProvenance: route.streetlightProvenance,
        dataNotes: route.dataNotes);

    final travelled = total - remaining;
    SegmentScore? stretch;
    for (final segment in route.segments) {
      if (travelled >= segment.startM && travelled <= segment.endM) {
        stretch = segment;
        break;
      }
    }

    final wide = NwBreakpoints.isWide(context);
    final panelHeight = MediaQuery.sizeOf(context).height * 0.32;

    return Scaffold(
      backgroundColor: NwColors.canvas,
      body: Stack(
        fit: StackFit.expand,
        children: [
          Positioned.fill(
            child: args.offline ? OfflineRouteMap(coordinates: route.coordinates, current: _live) : NightMap(
              center: current,
              zoom: 17,
              routes: [visibleRoute],
              highlightedRouteId: route.routeId,
              destination: args.destination,
              current: _live,
              follow: _following,
              navigation: MapNavigation(
                bearing: bearing,
                recenterToken: _recenterVersion,
                padding: EdgeInsets.fromLTRB(
                    24,
                    MediaQuery.paddingOf(context).top + 130,
                    24,
                    panelHeight + MediaQuery.paddingOf(context).bottom + 30),
                onPan: () {
                  if (_following) setState(() => _following = false);
                },
              ),
            ),
          ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  wide ? 24 : 12,
                  12,
                  wide ? 24 : 12,
                  0,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        NwIconButton(
                          icon: Icons.close_rounded,
                          tooltip: 'End navigation',
                          onPressed: _endTrip,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _GuidanceCard(
                            arrived: arrived,
                            bearing: bearing,
                            remaining: _distance(remaining),
                            eta: _duration(etaSeconds),
                            offRoute: _progress.offRoute,
                            instruction: _progress.offRoute || _gpsUnavailable
                                ? null : _voice.next(route, _progress.travelledM)?.instruction,
                          ),
                        ),
                        PopupMenuButton<String>(
                          tooltip: 'Navigation options',
                          onSelected: (value) async {
                            if (value == 'share') {
                              await _sharingPanel();
                            } else if (value == 'replan') {
                              await _replan();
                            } else if (value == 'monitor') {
                              setState(() { _reassessment = !_reassessment; _routeNotice = null; });
                            } else if (value == 'offline') {
                              await _saveOffline();
                            } else {
                              setState(() => _voiceEnabled = !_voiceEnabled);
                              if (!_voiceEnabled) await _voice.stop();
                            }
                          },
                          itemBuilder: (_) => [
                            if (!widget.args.offline)
                              const PopupMenuItem(value: 'share', child: Text('Trusted sharing & check-ins')),
                            if (!widget.args.offline)
                              PopupMenuItem(value:'monitor', child:Text(_reassessment ? 'Turn periodic route checks off' : 'Enable route checks every 5 minutes')),
                            if (!widget.args.offline)
                              const PopupMenuItem(value: 'replan', child: Text('Reassess route')),
                            PopupMenuItem(value: 'voice', child: Text(_voiceEnabled ? 'Turn voice guidance off' : 'Turn voice guidance on')),
                            if (!widget.args.offline)
                              const PopupMenuItem(value: 'offline', child: Text('Save trip offline')),
                          ],
                        ),
                      ],
                    ),
                    if (_routeNotice != null)
                      Align(alignment:Alignment.centerLeft, child:TextButton(
                        onPressed:_replan, child:Text(_routeNotice!))),
                    if (_sharing.overdue)
                      Align(alignment: Alignment.centerLeft, child: TextButton(
                        onPressed: _sharingPanel, child: const Text('Check-in overdue · Check in'))),
                    if (_progress.offRoute && !widget.args.offline)
                      Align(alignment: Alignment.centerLeft, child: TextButton(
                        onPressed: _replanning ? null : _replan, child: const Text('Off route · Compare new routes'))),
                    if (_gpsUnavailable || _live == null)
                      Padding(
                        padding: const EdgeInsets.only(top: 8, left: 58),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                StatusChip(
                                  label: _gpsUnavailable
                                      ? 'Waiting for GPS — route progress paused'
                                      : 'Waiting for a GPS fix…',
                                  icon: Icons.gps_off_rounded,
                                  color: NwColors.warning,
                                  background: NwColors.warningSoft,
                                ),
                                if (_gpsUnavailable)
                                  Text(_gpsMessage ?? 'Waiting for GPS',
                                      style: NwText.small),
                                if (_gpsUnavailable)
                                  Wrap(children: [
                                    TextButton(
                                        onPressed: () => ref
                                            .read(locationServiceProvider)
                                            .openSettings(),
                                        child: const Text('Location settings')),
                                    TextButton(
                                        onPressed: _startGps,
                                        child: const Text('Retry GPS')),
                                  ]),
                              ]),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
          Positioned(
            right: wide ? 24 : 14,
            bottom: panelHeight + 20,
            child: SafeArea(
              top: false,
              child: NwIconButton(
                icon: Icons.my_location_rounded,
                tooltip: 'Recenter on your position',
                dark: true,
                filledColor: NwColors.ink,
                onPressed: () => setState(() {
                  _following = true;
                  _recenterVersion++;
                }),
              ),
            ),
          ),
          Positioned(
            left: wide ? 24 : 12,
            right: wide ? null : 12,
            bottom: 0,
            child: SafeArea(
              top: false,
              child: ConstrainedBox(
                constraints:
                    BoxConstraints(maxWidth: 460, maxHeight: panelHeight),
                child: SingleChildScrollView(
                    child: _TripPanel(
                  arrived: arrived,
                  wide: wide,
                  distance: _distance(remaining),
                  total: _distance(total),
                  eta: _duration(etaSeconds),
                  arrival: _arrival(etaSeconds),
                  progress: progress,
                  score: route.summary.safetyScore,
                  offline: args.offline,
                  stretchScore: stretch?.score,
                  warning: stretch != null && stretch.warnings.isNotEmpty
                      ? humanizeWarning(stretch.warnings.first)
                      : null,
                  mode: args.mode,
                  gpsLive: _live != null && !_gpsUnavailable,
                  onReport: () => context.push('/report', extra: current),
                  onEmergency: () => context.push('/emergency', extra: current),
                  onEnd: _endTrip,
                )),
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _distance(double metres) {
    if (metres >= 1000) return '${(metres / 1000).toStringAsFixed(1)} km';
    return '${metres.round()} m';
  }

  String _duration(int seconds) {
    if (seconds < 60) return '<1 min';
    final minutes = (seconds / 60).round();
    if (minutes < 60) return '$minutes min';
    return '${minutes ~/ 60} h ${minutes % 60} min';
  }

  String _arrival(int seconds) {
    final time = DateTime.now().add(Duration(seconds: seconds));
    final hh = time.hour.toString().padLeft(2, '0');
    final mm = time.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }
}

class _GuidanceCard extends StatelessWidget {
  const _GuidanceCard({
    required this.arrived,
    required this.bearing,
    required this.remaining,
    required this.eta,
    required this.offRoute,
    this.instruction,
  });

  final bool arrived;
  final double bearing;
  final String remaining;
  final String eta;
  final bool offRoute;
  final String? instruction;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 12, 16, 12),
      decoration: BoxDecoration(
        color: NwColors.panel,
        borderRadius: BorderRadius.circular(NwRadii.control),
        border: Border.all(color: NwColors.line),
        boxShadow: const [
          BoxShadow(
            color: Color(0x14111410),
            blurRadius: 18,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: arrived ? NwColors.accent : NwColors.ink,
              borderRadius: BorderRadius.circular(13),
            ),
            child: Icon(
              arrived ? Icons.flag_rounded : Icons.navigation_rounded,
              size: 20,
              color: arrived ? NwColors.ink : NwColors.accent,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  arrived
                      ? 'DESTINATION REACHED'
                      : offRoute
                          ? 'OFF ROUTE: RETURN TO ROUTE'
                          : 'FOLLOW ROUTE',
                  style: NwText.eyebrow.copyWith(
                    color: arrived ? NwColors.accentDeep : NwColors.textMuted,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  arrived
                      ? 'You are near your destination'
                      : offRoute
                          ? 'Return to the highlighted route'
                          : instruction ?? '${Geo.compass(bearing)} · $remaining to go',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: NwText.h3.copyWith(
                    fontFamily: 'SpaceGrotesk',
                    fontSize: 16,
                  ),
                ),
                if (!arrived) ...[
                  const SizedBox(height: 1),
                  Text('About $eta remaining', style: NwText.small),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _TripPanel extends StatelessWidget {
  const _TripPanel({
    required this.arrived,
    required this.wide,
    required this.distance,
    required this.total,
    required this.eta,
    required this.arrival,
    required this.progress,
    required this.score,
    required this.offline,
    required this.stretchScore,
    required this.warning,
    required this.mode,
    required this.gpsLive,
    required this.onReport,
    required this.onEmergency,
    required this.onEnd,
  });

  final bool arrived;
  final bool wide;
  final String distance;
  final String total;
  final String eta;
  final String arrival;
  final double progress;
  final int score;
  final bool offline;
  final int? stretchScore;
  final String? warning;
  final String mode;
  final bool gpsLive;
  final VoidCallback onReport;
  final VoidCallback onEmergency;
  final VoidCallback onEnd;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(wide ? NwRadii.card : NwRadii.sheet);
    return Container(
      decoration: BoxDecoration(
        color: NwColors.surface,
        borderRadius: radius,
        border: Border.all(color: NwColors.line),
        boxShadow: const [
          BoxShadow(
            color: Color(0x24111410),
            blurRadius: 34,
            offset: Offset(0, 14),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: radius,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          arrived ? 'TRIP COMPLETE' : 'DISTANCE LEFT',
                          style: NwText.eyebrow,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          arrived ? 'You have arrived' : distance,
                          style: NwText.display.copyWith(
                            fontSize: arrived ? 27 : 34,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          arrived
                              ? 'Finish the trip when you are ready.'
                              : '$eta remaining · arrive $arrival',
                          style: NwText.bodyMuted,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  if (!offline) ScoreBadge(score: score, size: 58),
                ],
              ),
              const SizedBox(height: 14),
              NwProgressBar(value: progress),
              const SizedBox(height: 4),
              Row(
                children: [
                  Text(
                    '${(progress * 100).round()}% of the route',
                    style: NwText.small,
                  ),
                  const Spacer(),
                  Text(total, style: NwText.small),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (!offline) NwPill(
                    label: stretchScore == null
                        ? 'Route $score/100'
                        : 'This stretch $stretchScore/100',
                    icon: Icons.shield_outlined,
                    color: NwTheme.scoreColor(stretchScore ?? score),
                  ),
                  NwPill(
                    label: mode == 'walk' ? 'Walking' : 'Driving',
                    icon: mode == 'walk'
                        ? Icons.directions_walk_rounded
                        : Icons.directions_car_outlined,
                    color: NwColors.textMuted,
                  ),
                  NwPill(
                    label: offline ? 'Offline snapshot' : gpsLive ? 'GPS live' : 'Start point',
                    icon: gpsLive
                        ? Icons.my_location_rounded
                        : Icons.location_on_outlined,
                    color: gpsLive ? NwColors.success : NwColors.textMuted,
                  ),
                ],
              ),
              if (warning != null) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                  decoration: BoxDecoration(
                    color: NwColors.warningSoft,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(
                        Icons.warning_amber_rounded,
                        color: NwColors.warning,
                        size: 15,
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          warning!,
                          style: NwText.small.copyWith(
                            color: NwColors.inkSoft,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: _PanelAction(
                      icon: Icons.flag_outlined,
                      label: 'Report',
                      onTap: onReport,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _PanelAction(
                      icon: Icons.emergency_outlined,
                      label: 'Emergency',
                      onTap: onEmergency,
                      danger: true,
                    ),
                  ),
                  const SizedBox(width: 8),
                  NwIconButton(
                    icon: Icons.stop_circle_outlined,
                    tooltip: 'End trip',
                    onPressed: onEnd,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PanelAction extends StatelessWidget {
  const _PanelAction({
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final color = danger ? NwColors.danger : NwColors.ink;
    return Material(
      color: NwColors.panel,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(NwRadii.control),
        side: BorderSide(
          color: danger
              ? NwColors.danger.withValues(alpha: 0.45)
              : NwColors.lineStrong,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(NwRadii.control),
        onTap: onTap,
        child: SizedBox(
          height: 48,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 16, color: color),
              const SizedBox(width: 7),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: NwText.label.copyWith(color: color),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ShareSetup extends StatefulWidget {
  const _ShareSetup({required this.alertsAvailable});
  final bool alertsAvailable;
  @override
  State<_ShareSetup> createState() => _ShareSetupState();
}
class _ShareSetupState extends State<_ShareSetup> {
  int minutes = 60, interval = 15;
  String email = '';
  bool notify = false;
  final form = GlobalKey<FormState>();
  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Set up sharing'),
    content: Form(key:form, child: SingleChildScrollView(child: Column(mainAxisSize:MainAxisSize.min, children:[
      const Text('Anyone with the link can see your latest location. Share only with someone you trust.'),
      DropdownButtonFormField<int>(value:minutes, decoration:const InputDecoration(labelText:'Share for'),
        items:[30,60,120,240].map((v)=>DropdownMenuItem(value:v,child:Text('$v minutes'))).toList(),
        onChanged:(v)=>setState(()=>minutes=v!)),
      DropdownButtonFormField<int>(value:interval, decoration:const InputDecoration(labelText:'Check in every'),
        items:[5,15,30,60].map((v)=>DropdownMenuItem(value:v,child:Text('$v minutes'))).toList(),
        onChanged:(v)=>setState(()=>interval=v!)),
      if (widget.alertsAvailable) ...[
        CheckboxListTile(value:notify, onChanged:(v)=>setState(()=>notify=v ?? false),
          title:const Text('Notify a trusted contact if I miss a check-in')),
        if (notify) TextFormField(key:const ValueKey('contact'), keyboardType:TextInputType.emailAddress,
          decoration:const InputDecoration(labelText:'Trusted contact email'),
          onChanged:(v)=>email=v.trim(),
          validator:(v)=>v != null && RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v.trim()) ? null : 'Enter a valid email'),
      ] else const Text('Contact alerts are unavailable on this server.'),
    ]))),
    actions:[
      TextButton(onPressed:()=>Navigator.pop(context),child:const Text('Cancel')),
      TextButton(onPressed:(){
        if (form.currentState!.validate()) Navigator.pop(context,
          (minutes:minutes, interval:interval, email:notify ? email : null));
      },child:const Text('Start sharing')),
    ],
  );
}
