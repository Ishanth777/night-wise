import { getEnv } from '../config/env.js';
import log from '../lib/logger.js';
import type { ValhallaRouteCandidate } from './valhalla.js';

const ROUTES_API_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const TIMEOUT_MS = 12000;

export interface TrafficDurationOptions {
  mode: 'walk' | 'vehicle';
  vehicleType?: 'car' | 'two_wheeler' | null;
  departureTime: Date;
}

/**
 * Fetches traffic-aware travel durations (in seconds) from Google Routes API v2
 * for each Valhalla candidate route when `GOOGLE_MAPS_API_KEY` is configured.
 * Supports `car` (`DRIVE`) and `two_wheeler` (`TWO_WHEELER`) with `TRAFFIC_AWARE`.
 * Returns `null` per candidate if unconfigured, walking, or on upstream failure.
 */
export async function fetchTrafficDurations(
  candidates: ValhallaRouteCandidate[],
  opts: TrafficDurationOptions,
): Promise<Array<number | null>> {
  const env = getEnv();
  if (!env.routesTrafficConfigured || !env.GOOGLE_MAPS_API_KEY || opts.mode !== 'vehicle') {
    return candidates.map(() => null);
  }

  const travelMode = opts.vehicleType === 'two_wheeler' ? 'TWO_WHEELER' : 'DRIVE';
  const apiKey = env.GOOGLE_MAPS_API_KEY;
  // Google Routes API requires departureTime to be in the future if specified.
  const departureIso =
    opts.departureTime.getTime() > Date.now() + 60_000
      ? opts.departureTime.toISOString()
      : undefined;

  const settled = await Promise.allSettled(
    candidates.map((candidate) =>
      computeRouteDuration(candidate.geometry, travelMode, apiKey, departureIso),
    ),
  );

  return settled.map((res, idx) => {
    if (res.status === 'fulfilled') return res.value;
    log.warn({ err: res.reason, candidateIdx: idx }, 'google routes traffic duration failed');
    return null;
  });
}

async function computeRouteDuration(
  geometry: number[][],
  travelMode: 'DRIVE' | 'TWO_WHEELER',
  apiKey: string,
  departureTime?: string,
): Promise<number | null> {
  if (geometry.length < 2) return null;
  const origin = geometry[0];
  const destination = geometry[geometry.length - 1];
  const intermediates = sampleIntermediates(geometry).map(([lng, lat]) => ({
    via: true as const,
    location: { latLng: { latitude: lat, longitude: lng } },
  }));

  const duration = await requestGoogleDuration(
    origin,
    destination,
    travelMode,
    apiKey,
    intermediates,
    departureTime,
  );
  if (duration != null || intermediates.length === 0) return duration;

  // Some Valhalla via-points snap onto restricted/one-way edges in Google's graph;
  // retry origin -> destination directly so live traffic is still applied.
  return requestGoogleDuration(origin, destination, travelMode, apiKey, [], departureTime);
}

async function requestGoogleDuration(
  origin: number[],
  destination: number[],
  travelMode: 'DRIVE' | 'TWO_WHEELER',
  apiKey: string,
  intermediates: Array<{ via: true; location: { latLng: { latitude: number; longitude: number } } }>,
  departureTime?: string,
): Promise<number | null> {
  const body: Record<string, unknown> = {
    origin: { location: { latLng: { latitude: origin[1], longitude: origin[0] } } },
    destination: { location: { latLng: { latitude: destination[1], longitude: destination[0] } } },
    travelMode,
    routingPreference: 'TRAFFIC_AWARE',
    units: 'METRIC',
  };
  if (intermediates.length > 0) body.intermediates = intermediates;
  if (departureTime) body.departureTime = departureTime;

  const res = await fetch(ROUTES_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`google_routes_${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { routes?: Array<{ duration?: string }> };
  return parseGoogleDurationS(data.routes?.[0]?.duration);
}

/** Sample up to 3 interior via-waypoints (25%, 50%, 75%) to anchor the candidate corridor. */
export function sampleIntermediates(geometry: number[][]): number[][] {
  if (geometry.length < 6) return [];
  const indices = [
    Math.floor(geometry.length * 0.25),
    Math.floor(geometry.length * 0.5),
    Math.floor(geometry.length * 0.75),
  ];
  const unique = [...new Set(indices)].filter((i) => i > 0 && i < geometry.length - 1);
  return unique.map((i) => geometry[i]);
}

/** Parses Google Routes protobuf Duration string (e.g. "1234s" or "1234.5s"). */
export function parseGoogleDurationS(raw: string | undefined): number | null {
  if (!raw || !raw.endsWith('s')) return null;
  const secs = Number(raw.slice(0, -1));
  return Number.isFinite(secs) && secs > 0 ? Math.round(secs) : null;
}
