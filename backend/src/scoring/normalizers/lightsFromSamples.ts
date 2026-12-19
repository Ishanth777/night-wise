import type { LightObservation, Provenance } from '../types.js';

/**
 * One 10 m sample point along a segment, produced by the corridor query.
 *  - inCoverage: the point lies inside the area the municipal streetlight dataset covers
 *    (see streetlight_coverage table). Outside it, "no pole nearby" means NOTHING.
 *  - nearestLightM: distance to the nearest known light, null if none within the search radius.
 */
export interface LightSample { inCoverage: boolean; nearestLightM: number | null }

/**
 * Builds the LightObservation the engine consumes.
 * Points outside the dataset's footprint are dropped (unknown), and if too few points are inside
 * we return null so the engine falls back to the road-class prior instead of reading
 * "no poles in the table" as "pitch dark".
 */
export function buildLightObservation(
  samples: LightSample[],
  o: { radiusM: number; lightCount: number; maxGapM: number | null; provenance: Provenance; maxAgeDays: number | null; updatedAt?: string | null; minInCoverageFraction?: number },
): LightObservation | null {
  if (samples.length === 0) return null;
  const inside = samples.filter((s) => s.inCoverage);
  if (inside.length / samples.length < (o.minInCoverageFraction ?? 0.5)) return null;
  const covered = inside.filter((s) => s.nearestLightM != null && s.nearestLightM <= o.radiusM).length;
  const official = o.provenance === 'official' || o.provenance === 'verified';
  return {
    count: o.lightCount,
    verifiedCount: official ? o.lightCount : 0,
    estCount: official ? 0 : o.lightCount,
    sampledPoints: inside.length,
    coveredPoints: covered,
    maxGapM: o.maxGapM,
    provenance: o.provenance,
    maxAgeDays: o.maxAgeDays,
    updatedAt: o.updatedAt ?? null,
  };
}
