import { BUSINESS_TYPES, googleOpenAt, type GooglePlace, type GooglePlacesSession } from '../integrations/google-places.js';
import { haversineM, type LatLng } from '../lib/geo.js';
import type { SegmentInput, ShopsObservation } from '../scoring/types.js';

export function distanceToLineM(point: LatLng, coordinates: number[][]): number {
  const latScale = 111320;
  const lngScale = latScale * Math.cos(point[0] * Math.PI / 180);
  let best = Infinity;
  for (let i = 1; i < coordinates.length; i++) {
    const a = [(coordinates[i - 1][0] - point[1]) * lngScale, (coordinates[i - 1][1] - point[0]) * latScale];
    const b = [(coordinates[i][0] - point[1]) * lngScale, (coordinates[i][1] - point[0]) * latScale];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy));
  }
  return best;
}

function category(place: GooglePlace): string {
  const types = [place.primaryType, ...(place.types ?? [])];
  const mapping: Record<string, string> = {
    supermarket: 'grocery', grocery_store: 'grocery', convenience_store: 'convenience',
    gas_station: 'fuel', pharmacy: 'pharmacy', cafe: 'cafe', restaurant: 'restaurant',
    bakery: 'bakery', atm: 'atm', bank: 'bank',
  };
  for (const type of types) if (type && mapping[type]) return mapping[type];
  return 'other';
}

export function googleShops(places: GooglePlace[], coordinates: number[][], corridorM: number, at: Date): ShopsObservation {
  const seen = new Set<string>();
  const items = places.flatMap((place) => {
    if (seen.has(place.id)) return [];
    seen.add(place.id);
    const distance = distanceToLineM([place.location.latitude, place.location.longitude], coordinates);
    if (distance > corridorM) return [];
    return [{ category: category(place), open: googleOpenAt(place, at), hoursProvenance: 'google' as const,
      weight: 1, distanceToRouteM: distance }];
  });
  const openDistances = items.filter((item) => item.open === true).map((item) => item.distanceToRouteM);
  return { source: 'google', items, total: items.length,
    hoursKnownCount: items.filter((item) => item.open !== null).length,
    unknownCount: items.filter((item) => item.open === null).length,
    nearestOpenM: openDistances.length ? Math.min(...openDistances) : null };
}

/** Bounded, evenly spaced sampling; report gaps explicitly instead of implying a complete inventory. */
export async function enrichGoogleCorridor(
  segments: SegmentInput[], coordinates: number[][][], corridorM: number, at: Date,
  google: GooglePlacesSession, maxRequests: number,
): Promise<SegmentInput[]> {
  const shopSamples = Math.min(segments.length, Math.max(1, maxRequests - 1));
  const covered = new Set<number>();
  for (let n = 0; n < shopSamples; n++) {
    const index = Math.min(segments.length - 1, Math.floor((n + 0.5) * segments.length / shopSamples));
    const line = coordinates[index];
    if (!line?.length) continue;
    const p = line[Math.floor(line.length / 2)];
    const center: LatLng = [p[1], p[0]];
    const minRadius = segments.length > shopSamples ? 450 : 175;
    const radius = Math.min(1000, Math.max(minRadius,
      ...line.map((q) => haversineM(center, [q[1], q[0]]) + corridorM + 5)));
    const places = await google.nearby(center[0], center[1], radius, BUSINESS_TYPES);
    if (!places) continue;
    for (let i = 0; i < segments.length; i++) {
      if (covered.has(i)) continue;
      // Only replace the local shop observations when the whole stretch was queried.
      if (!coordinates[i].every((q) => haversineM(center, [q[1], q[0]]) + corridorM <= radius)) continue;
      const shopsObs = googleShops(places, coordinates[i], corridorM, at);
      segments[i].shops = shopsObs;
      const openCount = shopsObs.items.filter((item) => item.open === true).length;
      const observedActivity = Math.min(1, openCount * 0.14 + shopsObs.total * 0.04);
      const basePrior = segments[i].activity?.prior ?? 0.3;
      segments[i].activity = {
        prior: Number((0.35 * basePrior + 0.65 * observedActivity).toFixed(2)),
        conf: shopsObs.hoursKnownCount > 0 ? 0.7 : 0.55,
        provenance: 'google',
      };
      covered.add(i);
    }
  }
  // A separate facility search prevents restaurants from consuming all 20 results.
  const middle = coordinates[Math.floor(coordinates.length / 2)];
  if (middle?.length && maxRequests > 1) {
    const p = middle[Math.floor(middle.length / 2)];
    const places = await google.nearby(p[1], p[0], 2000, ['police', 'hospital']);
    if (places) {
      for (let i = 0; i < segments.length; i++) {
        const facilities = places.filter((place) => place.businessStatus !== 'CLOSED_PERMANENTLY');
        const nearest = (type: string) => {
          const distances = facilities.filter((place) => place.primaryType === type || place.types?.includes(type))
            .map((place) => distanceToLineM([place.location.latitude, place.location.longitude], coordinates[i]))
            .filter((distance) => distance <= 2000);
          return distances.length ? Math.round(Math.min(...distances)) : null;
        };
        const police = nearest('police'), hospital = nearest('hospital');
        if (police != null || hospital != null) segments[i].emergency = {
          nearestPoliceM: police, nearestHospitalM: hospital, provenance: 'google',
        };
      }
    }
  }
  for (let i = 0; i < segments.length; i++) {
    segments[i].warnings = [...(segments[i].warnings ?? []), ...google.warnings];
    if (!covered.has(i)) segments[i].warnings!.push('google_places_partial_coverage');
  }
  return segments;
}
