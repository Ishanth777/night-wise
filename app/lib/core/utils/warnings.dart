/// Engine warnings are stable machine codes; the UI always renders human copy
/// (plan §12.4 — no raw codes or colour-only signals).
String humanizeWarning(String raw) {
  final redistMatch = RegExp(r'^weights_redistributed:(.+)$').firstMatch(raw);
  if (redistMatch != null) {
    final labels = {
      'shops': 'Open businesses',
      'lights': 'Street lighting',
      'emergency': 'Emergency access',
      'activity': 'Footfall',
      'community': 'Community reports',
    };
    final missing = redistMatch
        .group(1)!
        .split(',')
        .map((k) => labels[k.trim()] ?? k.trim())
        .toList();
    final remaining = (5 - missing.length).clamp(1, 5);
    return 'Missing data for ${missing.join(', ')} — weightage was distributed equally among the remaining $remaining indicator${remaining == 1 ? '' : 's'}.';
  }
  final darkStretch = RegExp(r'^dark_stretch_(\d+)m$').firstMatch(raw);
  if (darkStretch != null) {
    final metres = darkStretch.group(1);
    return 'About $metres m has no verified street lighting.';
  }
  switch (raw) {
    case 'daytime_lights_ignored':
      return 'Daytime (6 AM–6 PM): street lighting is not used, and its weightage is distributed equally among the other indicators.';
    case 'google_places_partial_coverage':
      return 'Google Maps data covers sampled stretches; other stretches use available local data.';
    case 'google_places_budget_limited':
      return 'Fresh business data is limited right now; some signals use local data.';
    case 'google_places_unavailable':
      return 'Google Maps place data is temporarily unavailable; local data is used where available.';
    case 'unverified_lighting':
      return 'Lighting data on this route is not field-verified.';
    case 'low_shop_data_confidence':
      return 'Few nearby businesses have known opening hours.';
    case 'low_data_void_stretch':
      return 'Parts of this route have very little available data.';
    case 'low_data_cap_applied':
      return 'The score is capped because data coverage is low.';
    case 'isolated_stretch':
      return 'This stretch has few people or open businesses at night.';
    case 'recent_safety_report':
      return 'A recent community safety report is nearby.';
    case 'poor_road_quality':
      return 'Road or footpath quality is poor here.';
    case 'no_footpath':
      return 'No footpath is mapped along part of this route.';
    default:
      return raw.replaceAll('_', ' ').replaceFirstMapped(
            RegExp(r'^[a-z]'),
            (match) => match.group(0)!.toUpperCase(),
          );
  }
}
