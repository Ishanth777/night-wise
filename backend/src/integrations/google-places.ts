import { getEnv } from '../config/env.js';
import { getRedis } from '../lib/cache.js';
import log from '../lib/logger.js';

export interface HoursPoint {
  day?: number;
  hour?: number;
  minute?: number;
  date?: { year: number; month: number; day: number };
}

export interface GooglePlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location: { latitude: number; longitude: number };
  primaryType?: string;
  types?: string[];
  businessStatus?: string;
  nationalPhoneNumber?: string;
  currentOpeningHours?: {
    openNow?: boolean;
    periods?: Array<{ open: HoursPoint; close?: HoursPoint }>;
  };
}

export const BUSINESS_TYPES = [
  'restaurant', 'cafe', 'bakery', 'convenience_store', 'supermarket',
  'grocery_store', 'pharmacy', 'gas_station', 'atm', 'bank',
];

const NEARBY_FIELDS = [
  'id', 'location', 'primaryType', 'types', 'businessStatus', 'currentOpeningHours',
].map((field) => `places.${field}`).join(',');

// Reserve before sending, atomically across all API instances. Count failed
// calls too. A missing Redis connection fails closed instead of bypassing limits.
export async function reserveGoogleRequest(): Promise<boolean> {
  const env = getEnv();
  const limit = Math.min(env.PLACES_MONTHLY_REQUEST_LIMIT,
    Math.floor(env.PLACES_MONTHLY_BUDGET_CAP_USD / env.PLACES_ESTIMATED_COST_PER_REQUEST_USD));
  const redis = getRedis();
  if (!redis || redis.status !== 'ready' || limit < 1) return false;
  try {
    const month = new Date().toISOString().slice(0, 7);
    const reserved = await redis.eval(
      `local count = tonumber(redis.call('GET', KEYS[1]) or '0')
       if count >= tonumber(ARGV[1]) then return 0 end
       redis.call('INCR', KEYS[1])
       redis.call('EXPIRE', KEYS[1], 3456000)
       return 1`,
      1, `google:request-allowance:${month}`, limit,
    );
    return Number(reserved) === 1;
  } catch {
    return false;
  }
}

/** One user request only. Places content never enters a persistent cache. */
export class GooglePlacesSession {
  private used = 0;
  private unavailable = false;
  private startedAt: number | undefined;
  readonly warnings = new Set<string>();
  private nearbyRequests = new Map<string, Promise<GooglePlace[] | null>>();

  constructor(private readonly maxRequests = getEnv().PLACES_MAX_REQUESTS_PER_RECOMMENDATION) {}

  nearby(lat: number, lng: number, radius: number, types: string[], details = false): Promise<GooglePlace[] | null> {
    const key = JSON.stringify([lat, lng, radius, types, details]);
    let pending = this.nearbyRequests.get(key);
    if (!pending) {
      pending = this.request('searchNearby', {
        includedTypes: types, maxResultCount: 20, rankPreference: 'DISTANCE',
        locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius } },
      }, details ? `${NEARBY_FIELDS},places.displayName,places.nationalPhoneNumber` : NEARBY_FIELDS);
      this.nearbyRequests.set(key, pending);
    }
    return pending;
  }

  search(textQuery: string, _near?: { lat: number; lng: number }): Promise<GooglePlace[] | null> {
    const bbox = getEnv().serviceBbox ?? { w: 77.30, e: 77.90, s: 12.70, n: 13.25 };
    return this.request('searchText', {
      textQuery,
      pageSize: 15,
      languageCode: 'en',
      regionCode: 'IN',
      locationRestriction: {
        rectangle: {
          low: { latitude: bbox.s, longitude: bbox.w },
          high: { latitude: bbox.n, longitude: bbox.e },
        },
      },
    }, 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryType');
  }

  private async request(method: string, body: unknown, fields: string): Promise<GooglePlace[] | null> {
    const env = getEnv();
    if (!env.placesConfigured) return null;
    if (this.unavailable) return null;
    this.startedAt ??= Date.now();
    const timeLeft = 25000 - (Date.now() - this.startedAt);
    if (timeLeft <= 0) {
      this.warnings.add('google_places_partial_coverage');
      return null;
    }
    if (this.used >= this.maxRequests) {
      this.warnings.add('google_places_budget_limited');
      return null;
    }
    this.used++;
    if (!await reserveGoogleRequest()) {
      this.warnings.add('google_places_budget_limited');
      return null;
    }
    try {
      const response = await fetch(`https://places.googleapis.com/v1/places:${method}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY!,
          'X-Goog-FieldMask': fields,
        },
        body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(1, Math.min(8000, timeLeft))),
      });
      if (!response.ok) {
        // Do not log response bodies, request headers, URLs with credentials,
        // or coordinates. An invalid key stops further calls for this request.
        log.warn({ status: response.status }, 'Google Places request failed; using available local data');
        if (response.status === 401 || response.status === 403 || response.status === 429) {
          this.unavailable = true;
        }
        this.warnings.add('google_places_unavailable');
        return null;
      }
      const raw = await response.json() as { places?: GooglePlace[] };
      return (raw.places ?? []).filter((place) => place.id &&
        Number.isFinite(place.location?.latitude) && Number.isFinite(place.location?.longitude));
    } catch (err) {
      log.warn({ err: (err as Error).name, message: (err as Error).message }, 'Google Places request error; using available local data');
      this.warnings.add('google_places_unavailable');
      return null;
    }
  }
}

/** Evaluate dated opening periods for the requested departure, including overnight hours.
 * `openNow` is used only for a departure close to the actual fetch time.
 */
export function googleOpenAt(place: GooglePlace, at: Date, fetchedAt = new Date()): boolean | null {
  if (place.businessStatus && place.businessStatus !== 'OPERATIONAL') return false;
  const hours = place.currentOpeningHours;
  if (!hours) return null;
  if (Math.abs(at.getTime() - fetchedAt.getTime()) <= 60000 && typeof hours.openNow === 'boolean') {
    return hours.openNow;
  }
  // Current hours start at midnight on the fetch date, in the place's timezone.
  // NightWise's service area is entirely IST. Past dates cannot be inferred.
  const offset = 5.5 * 3600000;
  const local = new Date(fetchedAt.getTime() + offset);
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset;
  const end = start + 7 * 86400000;
  if (at.getTime() < start || at.getTime() >= end) return null;
  const periods = hours.periods;
  if (!periods || periods.length === 0) return null;
  if (periods.some((period) => !period.close && period.open.day === 0 &&
    (period.open.hour ?? 0) === 0 && (period.open.minute ?? 0) === 0)) return true;
  const dated = periods.filter((period) => period.open.date && period.close?.date);
  if (dated.length !== periods.length) return null;
  const timestamp = (point: HoursPoint): number => Date.UTC(point.date!.year, point.date!.month - 1,
    point.date!.day, point.hour ?? 0, point.minute ?? 0) - offset;
  return dated.some((period) => at.getTime() >= timestamp(period.open) && at.getTime() < timestamp(period.close!));
}
