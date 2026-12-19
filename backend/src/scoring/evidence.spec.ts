import { describe, expect, it } from 'vitest';
import { scoreRoute, scoreSegments } from './engine.js';
import type { SegmentInput } from './types.js';

const ctx = { mode: 'walk' as const, at: new Date('2026-11-08T22:00:00+05:30'), darkHours: true };
export function evidenceFixture(): SegmentInput {
  return {
    id: 'fixture', index: 0, lengthM: 200, highwayClass: 'secondary',
    lights: { count: 10, verifiedCount: 10, estCount: 0, sampledPoints: 20, coveredPoints: 18,
      maxGapM: 20, provenance: 'verified', maxAgeDays: 10 },
    shops: { items: [{ category: 'pharmacy', open: true, hoursProvenance: 'verified', weight: 1, distanceToRouteM: 10 }],
      total: 1, hoursKnownCount: 1, unknownCount: 0, nearestOpenM: 10 },
    activity: { prior: 0.9, conf: 0.8, provenance: 'model_est' },
    emergency: { nearestPoliceM: 100, nearestHospitalM: 100, nearestCameraM: 10, provenance: 'official' },
    reports: [{ severity: 1, trust: 0.8, ageHours: 2, cell: 'a', verified: true }], roadQuality: null,
  };
}
const empty = (): SegmentInput => ({ id: 'empty', index: 0, lengthM: 200, highwayClass: 'unknown',
  lights: null, shops: null, activity: null, emergency: null, reports: [], roadQuality: null });
const segment = (s: SegmentInput) => scoreSegments([s], ctx).segments[0];

describe('evidence aware scoring', () => {
  it('uses normalized configured weights when all indicators are available', () => {
    const s = segment(evidenceFixture());
    const sum = Object.values(s.indicators).reduce((n, i) => n + (i.contribution ?? 0), 0);
    expect(s.score).toBe(Math.round(sum));
    expect(Object.values(s.indicators).filter(i => i.weight! > 0)).toHaveLength(6);
  });
  it.each([['lighting', true, false], ['camera', false, true], ['both', true, true]] as const)(
    'redistributes when %s is missing', (_name, noLights, noCamera) => {
      const f = evidenceFixture();
      if (noLights) f.lights = null;
      if (noCamera) f.emergency!.nearestCameraM = null;
      const s = segment(f);
      expect(s.confidence).toBeLessThan(segment(evidenceFixture()).confidence);
      expect(Object.values(s.indicators).reduce((n, i) => n + (i.weight ?? 0), 0)).toBeCloseTo(1, 4);
      if (noLights) expect(s.indicators.lights?.contribution).toBe(0);
      if (noCamera) expect(s.indicators.cameras?.contribution).toBe(0);
    });
  it('handles several missing indicators without adding priors', () => {
    const s = segment({ ...empty(), activity: { prior: 0.8, conf: 0.4, provenance: 'model_est' } });
    expect(s.score).toBe(80); expect(s.confidence).toBeLessThan(0.1);
  });
  it('marks all missing as unavailable', () => {
    const r = scoreRoute([empty()], ctx);
    expect(r.assessmentAvailable).toBe(false); expect(r.confidence).toBe(0);
    expect(r.segments[0].assessmentAvailable).toBe(false);
  });
  it('reduces confidence for stale lighting', () => {
    const f = evidenceFixture(); f.lights!.maxAgeDays = 400;
    const s = segment(f);
    expect(s.indicators.lights?.evidenceStatus).toBe('stale');
    expect(s.confidence).toBeLessThan(segment(evidenceFixture()).confidence);
  });
  it('reduces confidence for stale establishment records', () => {
    const f = evidenceFixture();
    f.shops!.updatedAt = '2025-01-01T00:00:00Z';
    const s = segment(f);
    expect(s.indicators.shops?.evidenceStatus).toBe('stale');
    expect(s.confidence).toBeLessThan(segment(evidenceFixture()).confidence);
  });
  it('excludes conflicting reports and discloses them', () => {
    const f = evidenceFixture(); f.reports[0].conflicting = true;
    const s = segment(f);
    expect(s.indicators.community?.evidenceStatus).toBe('conflicting');
    expect(s.indicators.community?.contribution).toBe(0);
  });
  it('preserves strong negative evidence', () => {
    const f = { ...empty(), lights: { ...evidenceFixture().lights!, coveredPoints: 0 } };
    expect(segment(f).score).toBe(0); expect(segment(f).assessmentAvailable).toBe(true);
  });
  it('preserves strong positive evidence', () => {
    const f = { ...empty(), lights: { ...evidenceFixture().lights!, coveredPoints: 20 } };
    expect(segment(f).score).toBe(100);
  });
  it('can have a high score and low confidence', () => {
    const s = segment({ ...empty(), activity: { prior: 0.95, conf: 0.25, provenance: 'model_est' } });
    expect(s.score).toBe(95); expect(s.confidence).toBeLessThan(0.1);
  });
  it('keeps route score independent of confidence at equal evidence coverage', () => {
    const a = evidenceFixture();
    const b = evidenceFixture();
    b.activity!.conf = 0.1;
    const first = scoreRoute([a], ctx);
    const second = scoreRoute([b], ctx);
    expect(second.score).toBe(first.score);
    expect(second.confidence).toBeLessThan(first.confidence);
  });
  it('can have a low score and high confidence', () => {
    const f = evidenceFixture(); f.lights!.coveredPoints = 0; f.activity!.prior = 0;
    f.shops!.items[0].open = false; f.emergency!.nearestPoliceM = 5000;
    f.emergency!.nearestHospitalM = 5000; f.emergency!.nearestCameraM = 490;
    f.reports = [{ severity: 5, trust: 1, ageHours: 0, cell: 'a', verified: true }];
    const s = segment(f); expect(s.score).toBeLessThan(20); expect(s.confidence).toBeGreaterThan(0.6);
  });
});
