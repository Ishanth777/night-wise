/**
 * Route Ranking Service (plan §10.2 pipeline):
 *  geocode/validate → Valhalla candidates → segmentize ≤250 m → corridor data
 *  → pure scoring engine → prune (detour budget, near-duplicates)
 *  → label (safest/fastest/balanced) → payload (plan §11.2 shape).
 */
import { createHash } from 'node:crypto';
import { modeConfig } from '../config/scoring.js';
import { getValhallaAlternates, type ValhallaRouteCandidate } from '../integrations/valhalla.js';
import { fetchTrafficDurations } from '../integrations/google-routes.js';
import { corridorData } from './geodata.service.js';
import { scoreRoute } from '../scoring/engine.js';
import { grade, type Mode, type RouteScoreOutput } from '../scoring/types.js';
import { cacheGet, cacheSet } from '../lib/cache.js';
import { archiveRouteDetails } from '../repositories/routes.repo.js';
import log from '../lib/logger.js';
import type { RecommendRequest } from '../api/schemas/index.js';
import { getEnv } from '../config/env.js';
import { GooglePlacesSession } from '../integrations/google-places.js';
import { haversineM } from '../lib/geo.js';

const DISCLAIMER =
  'NightWise safety scores are environmental estimates based on available indicators, not guarantees of personal safety.';

interface Evaluated {
  idx: number;
  candidate: ValhallaRouteCandidate;
  scored: RouteScoreOutput;
}

export interface RouteOptionDto {
  routeId: string;
  label: 'safest' | 'fastest' | 'balanced' | 'alternative';
  summary: {
    distanceM: number;
    durationS: number;
    safetyScore: number;
    confidence: number;
    safetyGrade: 'good' | 'moderate' | 'poor';
    tradeOff: string;
  };
  geometry: { type: 'LineString'; coordinates: number[][] };
  indicators: Record<string, unknown>;
  segments: Array<Record<string, unknown>>;
  warnings: string[];
  dataHealth: { streetlightProvenance: string; notes: string };
}

export interface RecommendationPayload {
  requestId: string;
  mode: Mode;
  computedFor: string;
  routes: RouteOptionDto[];
  dataHealth: Record<string, unknown>;
  disclaimer: string;
  meta: { took: number; cache: 'HIT' | 'MISS'; version: string };
}

export async function recommend(req: RecommendRequest, userId: string | null = null): Promise<RecommendationPayload> {
  const t0 = Date.now();
  const at = new Date(req.departureTime); // zod returns string; scoring uses Date
  const cacheKey = recCacheKey(req, at);
  const env = getEnv();
  const google = env.placesConfigured ? new GooglePlacesSession() : undefined;

  // Google opening-hours / live-traffic content is request-scoped; do not persist it in Redis or route archives.
  const bypassCache = Boolean(google || (env.routesTrafficConfigured && req.mode === 'vehicle'));
  const cachedRaw = bypassCache ? null : await cacheGet(cacheKey);
  if (cachedRaw) {
    const payload = JSON.parse(cachedRaw) as RecommendationPayload;
    payload.meta = { ...payload.meta, cache: 'HIT' };
    return payload;
  }

  const candidates = await getValhallaAlternates(
    { lat: req.origin.lat, lon: req.origin.lng },
    { lat: req.destination.lat, lon: req.destination.lng },
    { mode: req.mode, vehicleType: req.vehicleType, time: at },
  );
  ensure(candidates.length > 0, 'ROUTING_UNAVAILABLE', 'Valhalla returned no candidate routes');

  const trafficDurations = await fetchTrafficDurations(candidates, {
    mode: req.mode,
    vehicleType: req.vehicleType,
    departureTime: at,
  });
  let usedTrafficDurations = false;
  for (let i = 0; i < candidates.length; i++) {
    const trafficS = trafficDurations[i];
    if (trafficS != null && trafficS > 0) {
      candidates[i].durationS = trafficS;
      usedTrafficDurations = true;
    }
  }

  // score every candidate
  const evaluated: Evaluated[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const cfg = modeConfig(req.mode);
    const segments = await corridorForCandidate(candidates[i], req.mode, {
      lightRadiusM: cfg.coverageRadius,
      corridorM: cfg.corridor,
    }, at, google, Math.max(1, Math.floor(env.PLACES_MAX_REQUESTS_PER_RECOMMENDATION / candidates.length)));
    const scored = scoreRoute(segments, { mode: req.mode, at, darkHours: isDark(at) });
    evaluated.push({ idx: i, candidate: candidates[i], scored });
  }

  // prune near-identical geometries (plan §10.2 step 6)
  const unique = dedupeByIdentity(evaluated);

  // detour budget (plan §9.6 / Appendix A); always keep the engine's fastest (idx 0)
  const fastestS = Math.min(...unique.map((e) => e.candidate.durationS));
  const cfg = modeConfig(req.mode);
  const budgetS = Math.min(cfg.detour.maxExtraMin * 60, cfg.detour.maxFactor * fastestS);
  const within = unique.filter((e) => e.candidate.durationS <= fastestS + budgetS || e.idx === 0);
  const usable = within.length >= Math.min(3, unique.length) ? within : unique.slice(0, 3);

  const dtos = usable.map((e) => buildRouteDto(e, usable, req.mode));

  // labelling (plan §11.2)
  const fastestIdx = usable.reduce((best, e, i) => (e.candidate.durationS < usable[best].candidate.durationS ? i : best), 0);
  const safestIdx = dtos.reduce((best, d, i) => (d.summary.safetyScore > dtos[best].summary.safetyScore ? i : best), 0);
  const slider = req.userPrefs.safetyVsTime;
  const dMin = Math.min(...usable.map((e) => e.candidate.durationS));
  const dMax = Math.max(...usable.map((e) => e.candidate.durationS));
  const balancedIdx = dtos.reduce((best, d, i) => {
    const u = (slider * d.summary.safetyScore) / 100 - (1 - slider) * norm(usable[i].candidate.durationS, dMin, dMax);
    const ub = (slider * dtos[best].summary.safetyScore) / 100 - (1 - slider) * norm(usable[best].candidate.durationS, dMin, dMax);
    return u > ub ? i : best;
  }, 0);

  const routes: RouteOptionDto[] = dtos.map((dto, i) => ({
    ...dto,
    label: (i === safestIdx ? 'safest' : i === fastestIdx ? 'fastest' : i === balancedIdx ? 'balanced' : 'alternative') as RouteOptionDto['label'],
    summary: {
      ...dto.summary,
      tradeOff: buildTradeOff(dto, dtos[fastestIdx], dtos[safestIdx]),
    },
  }));

  const payload: RecommendationPayload = {
    requestId: `rw_${createHash('sha256').update(cacheKey).digest('hex').slice(0, 10)}`,
    mode: req.mode,
    computedFor: at.toISOString(),
    routes: routes as RouteOptionDto[],
    dataHealth: buildDataHealth(routes, usedTrafficDurations),
    disclaimer: DISCLAIMER,
    meta: { took: Date.now() - t0, cache: 'MISS', version: '1.0' },
  };

  // plan §11.2: identical (mode+OD rounded+time bucket) requests collapse
  if (!google) await cacheSet(cacheKey, JSON.stringify({ ...payload, meta: { ...payload.meta, took: 0 } }), 600);
  // Plan §11.1: `GET /routes/:routeId` must keep working after the 10-minute
  // recommendation cache expires. Archival is best-effort so a storage hiccup
  // never breaks the core recommend call.
  try {
    if (!google) await archiveRouteDetails(payload.routes, {
      userId,
      mode: payload.mode,
      computedFor: payload.computedFor,
      requestId: payload.requestId,
      disclaimer: payload.disclaimer,
      dataHealth: payload.dataHealth,
    });
  } catch (err) {
    log.warn({ err }, 'route detail archive failed');
  }
  log.info({ took: payload.meta.took, n: payload.routes.length }, 'recommend complete');
  return payload;
}

// ----------------------------------------------------------- internals

async function corridorForCandidate(
  c: ValhallaRouteCandidate,
  mode: Mode,
  params: { lightRadiusM: number; corridorM: number },
  at: Date,
  google?: GooglePlacesSession,
  googleRequestAllowance?: number,
) {
  const coords = c.geometry.map((p) => [Number(p[0]), Number(p[1])]);
  const segments = splitAt250(coords);
  return corridorData({
    google,
    googleRequestAllowance,
    mode,
    at,
    segments,
    lightRadiusM: params.lightRadiusM,
    corridorM: params.corridorM,
  });
}

function splitAt250(coords: number[][]): number[][][] {
  const segs: number[][][] = [];
  let cur: number[][] = [coords[0]];
  let len = 0;
  for (let i = 1; i < coords.length; i++) {
    const step = haversineM(
      [coords[i - 1][1], coords[i - 1][0]],
      [coords[i][1], coords[i][0]],
    );
    if (cur.length >= 2 && len + step > 250) {
      segs.push(cur);
      cur = [coords[i - 1]];
      len = 0;
    }
    cur.push(coords[i]);
    len += step;
  }
  if (cur.length >= 2) segs.push(cur);
  return segs;
}

function isDark(at: Date): boolean {
  // IST night-time heuristics (plan FR-105) — lighting matters 18:00–06:00 IST
  const istHour = (at.getTime() + 5.5 * 3600e3) % 86400e3 / 3600e3;
  const h = Math.floor(istHour);
  return h >= 18 || h < 6;
}

function norm(v: number, min: number, max: number): number {
  return max > min ? (v - min) / (max - min) : 0;
}

function dedupeByIdentity(evaluated: Evaluated[]): Evaluated[] {
  const kept: Evaluated[] = [];
  for (const e of evaluated) {
    const dup = kept.some((k) => sharedEndsRatio(k.candidate.geometry, e.candidate.geometry) > 0.85);
    if (!dup) kept.push(e);
  }
  return kept;
}

/** fraction of sampled anchor vertices that lie within ~20 m of the other geometry */
function sharedEndsRatio(a: number[][], b: number[][]): number {
  const sample = [a[Math.floor(a.length * 0.25)] ?? a[0], a[Math.floor(a.length * 0.75)] ?? a[0]];
  const hit = sample.filter((p) =>
    b.some((q) => haversineM([p[1], p[0]], [q[1], q[0]]) < 20),
  ).length;
  return hit / sample.length;
}

function buildRouteDto(e: Evaluated, byIndex: Evaluated[], mode: Mode): RouteOptionDto {
  const o = e.scored;
  const indicatorOutput: Record<string, unknown> = {};
  const keys = Object.keys(o.segments[0]?.indicators ?? {});
  const totalLen = Math.max(1, o.segments.reduce((s, x) => s + x.lengthM, 0));
  for (const k of keys) {
    const lengthWeighted = o.segments.reduce(
      (acc, seg) => acc + (seg.indicators[k as keyof typeof seg.indicators]?.score ?? 0) * seg.lengthM, 0) / totalLen;
    const representative = o.segments.find((seg) => {
      const s = ind(seg, k).status;
      return s !== 'unknown' && s !== 'limited_data';
    }) ?? o.segments[0];
    const base = ind(representative, k);
    indicatorOutput[k] = {
      ...jsonClone(base.details ?? {}),
      score: Math.round(lengthWeighted) ?? 0,
      status: base.status,
      basis: base.basis,
      minLengthScore: Math.min(...o.segments.map((seg) => ind(seg, k)?.score ?? 0)),
      avgConfidence: round2(o.segments.reduce((s, seg) => s + (ind(seg, k)?.conf ?? 0), 0) / o.segments.length),
    };
  }

  const fastest = byIndex.reduce((f, x) => (x.candidate.durationS < f.candidate.durationS ? x : f));

  return {
    routeId: routeIdFor(e, mode),
    label: 'alternative',
    summary: {
      distanceM: Math.round(e.candidate.lengthKm * 1000),
      durationS: Math.round(e.candidate.durationS),
      safetyScore: o.score,
      confidence: o.confidence,
      safetyGrade: grade(o.score),
      tradeOff: fastestSum(e, fastest),
    },
    geometry: { type: 'LineString', coordinates: e.candidate.geometry as number[][] },
    indicators: indicatorOutput,
    segments: o.segments.map((seg) => ({
      segId: seg.index + 1,
      startM: seg.startM,
      endM: seg.endM,
      score: seg.score,
      confidence: seg.confidence,
      indicators: seg.indicators,
      warnings: seg.warnings,
    })),
    warnings: o.warnings,
    dataHealth: {
      streetlightProvenance: mostCommonLightsProvenance(o),
      notes: getEnv().placesConfigured
        ? 'Google Maps Places is queried on sampled stretches. Other stretches use available local data; check warnings and per-stretch sources. Fresh place data is not archived.'
        : 'Per-segment data provenance and decision traces in route details.',
    },
  };
}

function fastestSum(e: Evaluated, fastest: Evaluated): string {
  const extraS = Math.max(0, e.candidate.durationS - fastest.candidate.durationS);
  if (extraS < 30) return 'is among the fastest options';
  return `+${Math.round(extraS / 60)} min vs fastest`;
}

function buildTradeOff(dto: RouteOptionDto, fastest: RouteOptionDto, safest: RouteOptionDto): string {
  const extra = Math.max(0, dto.summary.durationS - fastest.summary.durationS);
  const delta = dto.summary.safetyScore - fastest.summary.safetyScore;
  let text = '';
  if (extra > 30) text += `+${Math.round(extra / 60)} min over fastest`;
  if (delta !== 0) {
    text += text ? ', ' : '';
    text += `${delta > 0 ? '+' : ''}${delta} safety points vs fastest`;
  }
  if (dto === safest) text += text ? ' — safest option' : 'safest option';
  if (!text) text = dto === fastest ? 'fastest option' : 'balanced option';
  return text;
}

function mostCommonLightsProvenance(o: RouteScoreOutput): string {
  const counts: Record<string, number> = { verified: 0, osm_tag: 0, model_est: 0 };
  for (const seg of o.segments) {
    const basis = String(seg.indicators.lights?.basis ?? 'light_model_est');
    if (basis.includes('verified')) counts.verified++;
    else if (basis.endsWith('light_osm')) counts.osm_tag++;
    else counts.model_est++;
  }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return top?.[0] ?? 'model_est';
}

function buildDataHealth(routes: Array<RouteOptionDto>, usedTrafficDurations = false): Record<string, unknown> {
  const prov = routes[0]?.dataHealth.streetlightProvenance ?? 'model_est';
  return {
    streetlightCoverage:
      prov === 'verified'
        ? 'verified lamp-post data on these routes'
        : 'partial — no verified lamp-post dataset confirmed for Bengaluru yet (plan §6.3); OSM lit tags and class priors used where available',
    travelTimeSource: usedTrafficDurations
      ? 'Google Routes API live traffic-aware duration'
      : 'Valhalla static road speeds (set GOOGLE_MAPS_API_KEY in backend/.env for live traffic)',
    poiHourCoverage: getEnv().placesConfigured
      ? 'Google Maps Places opening hours on sampled stretches; OSM hours and category priors in gaps. Sampling is bounded and is not a complete business inventory.'
      : 'OSM opening_hours + category priors; Google Places disabled or no key configured',
    businessPriority: 'Open businesses > street lighting > emergency access > other signals',
    googleMapsAttribution: getEnv().placesConfigured ? 'Google Maps' : undefined,
    googlePlacesWarnings: [...new Set(routes.flatMap((route) => route.warnings.filter((warning) => warning.startsWith('google_places_'))))],
    notes:
      'Unknown or unverified data lowers score confidence; it is never treated as closed or dangerous (plan FR-202). ' +
      'Long zero-data stretches are capped honestly (plan §9.8).',
  };
}

function recCacheKey(req: RecommendRequest, at: Date): string {
  const round = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  const ist = new Date(at.getTime() + 5.5 * 3600e3);
  const bucket = `${Math.floor(ist.getTime() / 86400e3)}:${Math.floor((ist.getUTCHours() * 60 + ist.getUTCMinutes()) / 10)}`;
  return `rec:equal-weights-v9:${req.mode}:${req.vehicleType ?? 'default'}:${round(req.origin)}:${round(req.destination)}:${bucket}:${req.userPrefs.safetyVsTime}`;
}

/**
 * Stable id over the full geometry so `GET /routes/:routeId` cannot collide
 * when two candidates share a starting vertex.
 */
function routeIdFor(e: Evaluated, mode: Mode): string {
  return `rt_${createHash('sha256')
    .update(getEnv().placesConfigured ? 'business-first-v2-google-live' : 'business-first-v2-local')
    .update(mode)
    .update(JSON.stringify(e.candidate.geometry))
    .digest('hex')
    .slice(0, 20)}`;
}

function ind(seg: RouteScoreOutput['segments'][number], k: string) {
  return (seg.indicators as Record<string, import('../scoring/types.js').IndicatorOutput>)[k];
}

function jsonClone<T>(v: T): T {
  return v == null ? v : (JSON.parse(JSON.stringify(v)) as T);
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** typed error helper used across services (plan error matrix §11.2) */
export function ensure(cond: unknown, code: string, message: string): asserts cond {
  if (!cond) {
    throw Object.assign(new Error(message), { code });
  }
}
