import { describe, expect, it, vi } from 'vitest';
import { distanceToLineM, enrichGoogleCorridor, googleShops } from './google-corridor.service.js';
import type { GooglePlace, GooglePlacesSession } from '../integrations/google-places.js';
import type { SegmentInput } from '../scoring/types.js';

const line = [[77.59, 12.97], [77.591, 12.97]];

describe('Google business corridor matching', () => {
  it('replaces only queried stretches and explicitly flags gaps', async () => {
    const lines = [line, line.map(([lng, lat]) => [lng + 0.01, lat])];
    const segments: SegmentInput[] = lines.map((_, index) => ({
      id: `s${index}`, index, lengthM: 110, highwayClass: 'residential', lights: null,
      shops: { source: 'osm', items: [], total: 0, hoursKnownCount: 0, unknownCount: 0, nearestOpenM: null },
      activity: null, reports: [], emergency: null, roadQuality: null,
    }));
    const nearby = vi.fn().mockResolvedValue([]);
    const session = { nearby, warnings: new Set<string>() } as unknown as GooglePlacesSession;
    const out = await enrichGoogleCorridor(segments, lines, 40, new Date(), session, 1);
    expect(nearby).toHaveBeenCalledTimes(1);
    expect(out[0].shops?.source).toBe('osm');
    expect(out[0].warnings).toContain('google_places_partial_coverage');
    expect(out[1].shops?.source).toBe('google');
    expect(out[1].shops?.total).toBe(0);
  });
  it('includes only businesses close to the route and never counts duplicate IDs twice', () => {
    const make = (id: string, latitude: number): GooglePlace => ({
      id, location: { latitude, longitude: 77.5905 }, primaryType: 'pharmacy',
      businessStatus: 'OPERATIONAL', currentOpeningHours: { openNow: true },
    });
    const nearby = make('near', 12.9701), far = make('far', 12.98);
    const shops = googleShops([nearby, nearby, far], line, 40, new Date());
    expect(shops.total).toBe(1);
    expect(shops.hoursKnownCount).toBe(1);
    expect(shops.items[0].open).toBe(true);
    expect(shops.items[0].hoursProvenance).toBe('google');
    expect(distanceToLineM([12.9701, 77.5905], line)).toBeCloseTo(11.132, 1);
  });
});
