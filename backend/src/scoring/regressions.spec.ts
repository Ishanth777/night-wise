import { describe, it, expect } from 'vitest';
import { scoreRoute, scoreSegments } from './engine.js';
import { aggregateRoute } from './aggregate.js';
import { normalizeCameras, normalizeEmergency } from './normalizers/index.js';
import { buildLightObservation } from './normalizers/lightsFromSamples.js';
import { isDarkHours } from './darkness.js';
import type { SegmentInput, SegmentOutput } from './types.js';

const NIGHT = new Date('2026-11-08T22:00:00+05:30');
const DAY = new Date('2026-11-08T11:00:00+05:30');
const night = { mode: 'walk' as const, at: NIGHT, darkHours: true };
const day = { mode: 'walk' as const, at: DAY, darkHours: false };

const seg = (p: Partial<SegmentInput> = {}): SegmentInput => ({
  id: 's', index: 0, lengthM: 200, highwayClass: 'residential',
  lights: null, shops: null, reports: [], roadQuality: null,
  activity: { prior: 0.2, conf: 0.5, provenance: 'model_est' },
  emergency: { nearestPoliceM: 1500, nearestHospitalM: 2000, provenance: 'osm' },
  ...p,
}) as SegmentInput;
const lights = (cov: number) => ({
  count: 8, verifiedCount: 8, estCount: 0, sampledPoints: 20, coveredPoints: Math.round(20 * cov),
  maxGapM: 30, provenance: 'official' as const, maxAgeDays: 30,
});
const out = (score: number, len = 250): SegmentOutput => ({
  id: 'x', index: 0, startM: 0, endM: len, lengthM: len, score, confidence: 0.7, indicators: {}, warnings: [],
  trace: { rawCounts: {}, usedPriors: {}, confidences: {} },
});
const route = (p: Partial<SegmentInput>, ctx: typeof night) =>
  scoreRoute([seg({ ...p, id: 'a', index: 0 }), seg({ ...p, id: 'b', index: 1 })], ctx);

describe('lighting: unknown is not dark, dark is not unknown', () => {
  it('missing lighting data adds no dark-stretch penalty', () => {
    expect(route({ lights: null }, night).darkPenalty).toBe(0);
  });
  it('a verified 0% coverage segment is scored (not dropped) and ranks below lit and below unknown', () => {
    const dark = route({ lights: lights(0) }, night);
    const unknown = route({ lights: null }, night);
    const lit = route({ lights: lights(0.9) }, night);
    expect(dark.segments[0].indicators.lights!.status).toBe('poor');
    expect(dark.score).toBeLessThan(unknown.score - 5);
    expect(lit.score).toBeGreaterThan(unknown.score);
  });
});

describe('daytime', () => {
  it('lighting data has zero influence on a daytime score', () => {
    const a = route({ lights: lights(0) }, day);
    const b = route({ lights: lights(1) }, day);
    expect(a.score).toBe(b.score);
    expect(a.darkPenalty).toBe(0);
  });
  it('a main road scores in the good band by day', () => {
    const r = route({
      highwayClass: 'secondary', activity: { prior: 0.5, conf: 0.5, provenance: 'model_est' },
      emergency: { nearestPoliceM: 600, nearestHospitalM: 1200, provenance: 'osm' },
      shops: { items: Array.from({ length: 8 }, () => ({ category: 'restaurant', open: null, hoursProvenance: 'osm' as const, weight: 1, distanceToRouteM: 20 })), total: 8, hoursKnownCount: 0, unknownCount: 8, nearestOpenM: null },
    }, day);
    expect(r.score).toBeGreaterThanOrEqual(60);
  });
  it('isDarkHours follows real sunset/sunrise instead of a fixed 6-18 window', () => {
    expect(isDarkHours(new Date('2026-12-17T12:00+05:30'))).toBe(false);
    expect(isDarkHours(new Date('2026-12-17T17:30+05:30'))).toBe(false); // 6pm window would also say day
    expect(isDarkHours(new Date('2026-12-17T18:15+05:30'))).toBe(true);  // after Dec sunset (~17:55)
    expect(isDarkHours(new Date('2026-12-17T06:00+05:30'))).toBe(true);  // before Dec sunrise (~06:35); fixed window says day
    expect(isDarkHours(new Date('2026-06-21T18:30+05:30'))).toBe(false); // June sunset is ~18:45
  });
});

describe('endpoint penalty', () => {
  it('does not fire on a uniform route or on short routes with no standout bad end', () => {
    for (const n of [2, 3, 5]) {
      const segs = Array.from({ length: n }, () => out(55));
      expect(aggregateRoute(segs, { mode: 'walk', lightCoverageBySegment: segs.map(() => null) }).endpointPenalty).toBe(0);
    }
  });
  it('still fires when an end segment is clearly the weak one', () => {
    const segs = [out(40), out(80), out(80), out(80)];
    expect(aggregateRoute(segs, { mode: 'walk', lightCoverageBySegment: [null, null, null, null] }).endpointPenalty).toBe(5);
  });
});

describe('emergency + cameras do not drag typical streets to zero', () => {
  it('police 1.5 km / hospital 2 km is a middling score, not ~16', () => {
    const n = normalizeEmergency({ nearestPoliceM: 1500, nearestHospitalM: 2000, provenance: 'osm' });
    expect(n.value).toBeGreaterThanOrEqual(35);
    expect(n.value).toBeLessThanOrEqual(60);
  });
  it('closer is still strictly better', () => {
    const f = (p: number) => normalizeEmergency({ nearestPoliceM: p, nearestHospitalM: 2000, provenance: 'official' }).value;
    expect(f(150)).toBeGreaterThan(f(800));
    expect(f(800)).toBeGreaterThan(f(2000));
  });
  it('a camera that is far away is unknown, not a zero', () => {
    expect(normalizeCameras({ nearestM: 900, provenance: 'osm' }).conf).toBe(0);
    expect(normalizeCameras({ nearestM: 100, provenance: 'osm' }).conf).toBeGreaterThan(0);
  });
  it('a far camera does not change the segment score', () => {
    const a = scoreSegments([seg({ cameras: null })], night).segments[0].score;
    const b = scoreSegments([seg({ cameras: { nearestM: 900, provenance: 'osm' } })], night).segments[0].score;
    expect(b).toBe(a);
  });
});

describe('buildLightObservation: only trust "no pole" inside the dataset footprint', () => {
  const o = { radiusM: 18, lightCount: 5, maxGapM: 40, provenance: 'official' as const, maxAgeDays: 100 };
  it('returns null when most samples fall outside the covered area', () => {
    const s = Array.from({ length: 20 }, (_, i) => ({ inCoverage: i < 4, nearestLightM: null }));
    expect(buildLightObservation(s, o)).toBeNull();
  });
  it('ignores outside-footprint samples when computing coverage', () => {
    const s = [
      ...Array.from({ length: 10 }, () => ({ inCoverage: true, nearestLightM: 10 })),
      ...Array.from({ length: 5 }, () => ({ inCoverage: false, nearestLightM: null })),
    ];
    const obs = buildLightObservation(s, o)!;
    expect(obs.sampledPoints).toBe(10);
    expect(obs.coveredPoints).toBe(10);
  });
});
