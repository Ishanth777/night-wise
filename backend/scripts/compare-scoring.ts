/** Reproduce the previous segment blend on deterministic synthetic inputs. */
import { writeFile } from 'node:fs/promises';
import { SCORING } from '../src/config/scoring.js';
import { scoreRoute } from '../src/scoring/engine.js';
import { aggregateRoute } from '../src/scoring/aggregate.js';
import { normalizeLights, normalizeShops, normalizeActivity, normalizeEmergency, normalizeCameras, normalizeRoadQuality, normalizeReports } from '../src/scoring/normalizers/index.js';
import { lightsPrior, shopsPrior, activityPrior, communityPrior, emergencyPrior, roadQualityPrior } from '../src/scoring/priors.js';
import type { SegmentInput, SegmentOutput, IndicatorKey } from '../src/scoring/types.js';

const at = new Date('2026-11-08T22:00:00+05:30');
const ctx = { mode: 'walk' as const, at, darkHours: true };
const empty: SegmentInput = { id: 'example', index: 0, lengthM: 200, highwayClass: 'secondary',
  lights: null, shops: null, activity: null, emergency: null, reports: [], roadQuality: null };
const lights = { count: 10, verifiedCount: 10, estCount: 0, sampledPoints: 20, coveredPoints: 18,
  maxGapM: 20, provenance: 'verified' as const, maxAgeDays: 10 };
const base: SegmentInput = { ...empty, lights,
  shops: { total: 1, hoursKnownCount: 1, unknownCount: 0, nearestOpenM: 10,
    items: [{ category: 'pharmacy', open: true, hoursProvenance: 'verified', weight: 1, distanceToRouteM: 10 }] },
  activity: { prior: 0.8, conf: 0.6, provenance: 'model_est' },
  emergency: { nearestPoliceM: 300, nearestHospitalM: 400, nearestCameraM: 50, provenance: 'official' },
};
const cases: Array<[string, SegmentInput]> = [
  ['Mapped signals, no reports', base], ['Lighting missing', { ...base, lights: null }],
  ['Camera missing', { ...base, emergency: { ...base.emergency!, nearestCameraM: null } }],
  ['Lighting and camera missing', { ...base, lights: null, emergency: { ...base.emergency!, nearestCameraM: null } }],
  ['Activity estimate only', { ...empty, activity: { prior: 0.8, conf: 0.4, provenance: 'model_est' } }],
  ['All missing', empty], ['Stale lighting', { ...base, lights: { ...lights, maxAgeDays: 400 } }],
  ['Measured unlit', { ...base, lights: { ...lights, coveredPoints: 0 } }],
];

function previous(s: SegmentInput) {
  const hour = 22;
  const raw = {
    lights: normalizeLights(s.lights, { verified: false }),
    shops: normalizeShops(s.shops, { corridor: 40, saturation: { shopsK: 3 }, hour }, () => 0.5),
    activity: normalizeActivity(s.activity), emergency: normalizeEmergency(s.emergency),
    cameras: normalizeCameras(s.cameras ?? (s.emergency ? { nearestM: s.emergency.nearestCameraM ?? null, provenance: s.emergency.provenance } : null)),
    road_quality: normalizeRoadQuality(s.roadQuality),
    community: s.reports.length ? normalizeReports(s.reports, { now: at, tauDays: 30, capRaw: 4 })
      : { value: 85, conf: 0.8, status: 'good' as const, basis: 'no_user_reports' },
  };
  const priors: Record<IndicatorKey, number> = {
    lights: lightsPrior('walk', s.highwayClass, hour), shops: shopsPrior('walk', s.highwayClass, hour),
    activity: activityPrior('walk', s.highwayClass, hour), community: communityPrior('walk', s.highwayClass, hour),
    emergency: emergencyPrior('walk', s.highwayClass), cameras: SCORING.cameras.neutralPrior,
    road_quality: roadQualityPrior('walk', s.highwayClass),
  };
  const keys = (Object.keys(raw) as IndicatorKey[]).filter(k => SCORING.modes.walk.weights[k] > 0);
  const usable = keys.filter(k => raw[k].status !== 'unknown' && raw[k].status !== 'limited_data' && raw[k].conf > 0);
  const active = usable.length ? usable : keys;
  const w = active.reduce((sum, k) => sum + SCORING.modes.walk.weights[k], 0);
  const blended = (k: IndicatorKey) => Math.round(raw[k].conf * raw[k].value + (1 - raw[k].conf) * priors[k]);
  const score = Math.round(active.reduce((sum, k) => sum + SCORING.modes.walk.weights[k] * blended(k) / w, 0));
  const confidence = usable.length >= 2 ? active.reduce((sum, k) => sum + SCORING.modes.walk.weights[k] * raw[k].conf / w, 0)
    : keys.reduce((sum, k) => sum + raw[k].conf, 0) / keys.length;
  const segment: SegmentOutput = { id: s.id, index: 0, startM: 0, endM: s.lengthM, lengthM: s.lengthM,
    score, confidence, indicators: {}, warnings: [], trace: { rawCounts: {}, usedPriors: {}, confidences: {} } };
  const agg = aggregateRoute([segment], { mode: 'walk', darkHours: true, lightCoverageBySegment: [raw.lights.details?.coverageRatio as number ?? null] });
  const cap = raw.lights.conf === 0 && raw.shops.conf === 0;
  return { score: cap ? Math.min(agg.score, SCORING.caps.lowDataCapScore) : agg.score, confidence: Math.min(confidence, cap ? 0.5 : 1), usable: usable.join(', ') };
}

const lines = ['# Scoring comparison', '', 'Synthetic, identical one-segment inputs. Previous values reproduce the former blend, empty-report bonus and low-data cap. No real locations are assessed.', '',
  '| Case | Previous score | Updated score | Previous confidence | Updated confidence | Updated evidence | Missing | Difference |',
  '| --- | ---: | ---: | ---: | ---: | --- | --- | --- |'];
const reasons: Record<string, string> = {
  'Mapped signals, no reports': 'Observed values replace prior blending; empty reports are excluded.',
  'Lighting missing': 'Lighting is excluded and remaining score weights are normalized.',
  'Camera missing': 'Unmapped cameras are excluded from the score.',
  'Lighting and camera missing': 'Both missing indicators reduce confidence.',
  'Activity estimate only': 'Only the inferred activity value contributes; low-data cap applies.',
  'All missing': 'No environmental assessment can be made.',
  'Stale lighting': 'Lighting remains identified as stale and its confidence is reduced.',
  'Measured unlit': 'Measured low lighting remains negative evidence.',
};
for (const [name, input] of cases) {
  const old = previous(input); const next = scoreRoute([input], ctx); const indicators = next.segments[0].indicators;
  const keys = Object.entries(indicators).filter(([, i]) => (i.weight ?? 0) > 0).map(([k]) => k);
  const missing = Object.entries(indicators).filter(([, i]) => i.evidenceStatus === 'missing').map(([k]) => k);
  lines.push(`| ${name} | ${old.score} | ${next.assessmentAvailable ? next.score : 'Unavailable'} | ${Math.round(old.confidence * 100)}% | ${Math.round(next.confidence * 100)}% | ${keys.join(', ') || 'None'} | ${missing.join(', ') || 'None'} | ${reasons[name]} |`);
}
lines.push('', 'The previous scorer blended observed values with class priors and awarded 85 points for an empty report list. The updated scorer uses available values directly, excludes unknowns from the score, and includes missing configured weights in confidence. A low coverage cap and the route risk penalties remain. Run `npx tsx scripts/compare-scoring.ts` from `backend` to regenerate.', '');
await writeFile('../docs/SCORING_COMPARISON.md', lines.join('\n'));
