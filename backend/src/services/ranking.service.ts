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
import { isDarkHours } from '../scoring/darkness.js';
import { grade, type Mode, type RouteScoreOutput } from '../scoring/types.js';
import { cacheGet, cacheSet } from '../lib/cache.js';
import { archiveRouteDetails } from '../repositories/routes.repo.js';
import log from '../lib/logger.js';
import type { RecommendRequest } from '../api/schemas/index.js';
import { getEnv } from '../config/env.js';
import { GooglePlacesSession } from '../integrations/google-places.js';
import { haversineM } from '../lib/geo.js';
import { sensitivityBand, routeOverlap, distinguishable } from './route-evidence.js';
import { accessibilityEvidence } from './accessibility-evidence.js';

const DISCLAIMER =
  'Night activity points summarize mapped activity and support signals. They are estimates, not safety ratings or guarantees of personal safety.';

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
    assessmentAvailable?: boolean;
    preferenceRank?: number;
    preferenceUtility?: number;
    uncertainty?: ReturnType<typeof sensitivityBand>;
    rankingDistinguishable?: boolean;
    outsidePreferredDetour?: boolean;
  };
  geometry: { type: 'LineString'; coordinates: number[][] };
  maneuvers?: ValhallaRouteCandidate['maneuvers'];
  accessibility?: Awaited<ReturnType<typeof accessibilityEvidence>>;
  indicators: Record<string, unknown>;
  segments: Array<Record<string, unknown>>;
  warnings: string[];
  dataHealth: { streetlightProvenance: string; notes: string };
  explanation?: Record<string, unknown>;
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

export function alternateWaypoints(from: {lat:number; lng:number}, to: {lat:number; lng:number}) {
  const scale = Math.cos((from.lat + to.lat) / 2 * Math.PI / 180);
  const dx = (to.lng - from.lng) * scale, dy = to.lat - from.lat;
  const length = Math.hypot(dx, dy);
  if (length < 0.001) return [];
  const offset = Math.min(0.016, Math.max(0.0025, length * 0.10));
  return [1, -1, 1.7, -1.7].map(f => ({
    lat: (from.lat + to.lat) / 2 + dx / length * offset * f,
    lng: (from.lng + to.lng) / 2 - dy / length * offset * f / scale,
  }));
}

export async function loadRouteCandidates(req: RecommendRequest): Promise<ValhallaRouteCandidate[]> {
  const from = { lat: req.origin.lat, lon: req.origin.lng };
  const to = { lat: req.destination.lat, lon: req.destination.lng };
  const opts = { mode: req.mode, vehicleType: req.vehicleType,
    time: new Date(req.departureTime), avoidSteps: req.avoidSteps };
  const initial = await getValhallaAlternates(from, to, opts);
  const env = getEnv();
  const addDistinct = (kept: ValhallaRouteCandidate[], candidates: ValhallaRouteCandidate[]) => {
    for (const c of candidates.sort((a,b) => a.durationS - b.durationS)) {
      if (kept.length >= 3) break;
      if (!kept.some(k => routeOverlap(k.geometry,c.geometry) > 0.85)) kept.push(c);
    }
    return kept;
  };
  if (!initial.length) return [];
  const fastest = Math.min(...initial.map(c => c.durationS));
  const comparable = (duration: number) => duration <= Math.min(fastest + 15*60, fastest * 1.6);
  const kept = addDistinct([], initial.filter(c => comparable(c.durationS)));
  if (kept.length >= 3) return kept;
  const points = alternateWaypoints(req.origin, req.destination).filter(p =>
    p.lat >= env.SERVICE_BBOX_S && p.lat <= env.SERVICE_BBOX_N &&
    p.lng >= env.SERVICE_BBOX_W && p.lng <= env.SERVICE_BBOX_E);
  // Request real road paths through nearby points. Discard failed or excessive detours.
  for (let i=0; i<points.length && kept.length < 3; i+=2) {
    const results = await Promise.allSettled(points.slice(i,i+2).map(p =>
      getValhallaAlternates(from,to,{...opts,via:{lat:p.lat,lon:p.lng}})));
    const eligible = results.flatMap(r => r.status === 'fulfilled' ? r.value : [])
      .filter(c => comparable(c.durationS));
    addDistinct(kept,eligible);
  }
  return kept;
}

// The factor is a maximum total duration multiplier.
export function withinDetourBudget(duration: number, fastest: number, maxExtraMin: number, maxFactor: number): boolean {
  return duration <= Math.min(fastest + maxExtraMin * 60, fastest * maxFactor);
}

export async function recommend(req: RecommendRequest, userId: string | null = null,
  sharedCandidates?: ValhallaRouteCandidate[]): Promise<RecommendationPayload> {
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
    payload.computedFor = at.toISOString();
    return payload;
  }

  // Traffic enrichment mutates durations. Each departure needs its own copy.
  const candidates = sharedCandidates
    ? sharedCandidates.map(c => ({ ...c }))
    : await loadRouteCandidates(req);
  ensure(candidates.length > 0, 'ROUTING_UNAVAILABLE', 'Valhalla returned no candidate routes');

  const trafficDurations = await fetchTrafficDurations(candidates, {
    mode: req.mode,
    vehicleType: req.vehicleType,
    departureTime: at,
  });
  let usedTrafficDurations = false;
  const ratios: number[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const trafficS = trafficDurations[i];
    if (trafficS != null && trafficS > 0) {
      if (candidates[i].durationS > 0) {
        ratios.push(trafficS / candidates[i].durationS);
      }
      candidates[i].durationS = trafficS;
      usedTrafficDurations = true;
    }
  }
  // If live traffic succeeded on some candidates but failed on another, scale
  // the remaining static Valhalla duration by the observed traffic ratio so it
  // never falsely beats traffic-aware routes as "fastest".
  if (usedTrafficDurations && ratios.length > 0) {
    ratios.sort((a, b) => a - b);
    const medianRatio = ratios[Math.floor(ratios.length / 2)];
    for (let i = 0; i < candidates.length; i++) {
      const trafficS = trafficDurations[i];
      if ((trafficS == null || trafficS <= 0) && candidates[i].durationS > 0) {
        candidates[i].durationS = Math.round(candidates[i].durationS * medianRatio);
      }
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
    const scored = scoreRoute(segments, {
      mode: req.mode,
      at,
      darkHours: isDarkHours(at, { lat: req.origin.lat, lng: req.origin.lng }),
    });
    evaluated.push({ idx: i, candidate: candidates[i], scored });
  }

  // prune near-identical geometries (plan §10.2 step 6)
  const unique = dedupeByIdentity(evaluated);

  // Retain only candidates within the configured detour budget.
  const fastestS = Math.min(...unique.map((e) => e.candidate.durationS));
  const cfg = modeConfig(req.mode);
  const preferred = (e: Evaluated) => withinDetourBudget(e.candidate.durationS, fastestS,
    cfg.detour.maxExtraMin, cfg.detour.maxFactor);
  const usable = unique.filter(preferred).concat(unique.filter(e => !preferred(e) &&
    e.candidate.durationS <= Math.min(fastestS + 15*60, fastestS * 1.6))).slice(0, 3);

  const dtos = usable.map((e) => buildRouteDto(e, usable, req.mode));
  if (req.mode === 'walk') {
    await Promise.all(dtos.map(async (dto) => {
      try { dto.accessibility = await accessibilityEvidence(dto.geometry.coordinates); }
      catch (err) { log.warn({err}, 'accessibility evidence unavailable'); }
    }));
  }

  // labelling (plan §11.2)
  const fastestIdx = usable.reduce((best, e, i) => (e.candidate.durationS < usable[best].candidate.durationS ? i : best), 0);
  const safestIdx = dtos.reduce((best, d, i) => (preferred(usable[i]) && d.summary.assessmentAvailable &&
    (!dtos[best].summary.assessmentAvailable || d.summary.safetyScore > dtos[best].summary.safetyScore) ? i : best), 0);
  const slider = req.userPrefs.safetyVsTime;
  const dMin = Math.min(...usable.map((e) => e.candidate.durationS));
  const dMax = Math.max(...usable.map((e) => e.candidate.durationS));
  const balancedIdx = dtos.reduce((best, d, i) => {
    const u = (slider * d.summary.safetyScore) / 100 - (1 - slider) * norm(usable[i].candidate.durationS, dMin, dMax);
    const ub = (slider * dtos[best].summary.safetyScore) / 100 - (1 - slider) * norm(usable[best].candidate.durationS, dMin, dMax);
    return preferred(usable[i]) && u > ub ? i : best;
  }, 0);

  const bestBand = dtos[safestIdx].summary.uncertainty!;
  const distinct = dtos.length > 1 && dtos[safestIdx].summary.assessmentAvailable &&
    dtos.every((d, i) => i === safestIdx || (d.summary.assessmentAvailable &&
      distinguishable(bestBand, d.summary.uncertainty!)));
  // Rank the observed estimates even when sensitivity bands overlap.
  // A unique higher score identifies a comparison choice, not proven safety.
  const highestIsUnique = dtos[safestIdx].summary.assessmentAvailable === true &&
    dtos.filter((d, i) => preferred(usable[i]) && d.summary.assessmentAvailable &&
      d.summary.safetyScore === dtos[safestIdx].summary.safetyScore).length === 1 &&
    dtos.some((d, i) => i !== safestIdx && preferred(usable[i]) && d.summary.assessmentAvailable);
  const routes: RouteOptionDto[] = dtos.map((dto, i) => ({
    ...dto,
    label: (i === safestIdx && highestIsUnique ? 'safest' : i === fastestIdx ? 'fastest' : i === balancedIdx ? 'balanced' : 'alternative') as RouteOptionDto['label'],
    summary: {
      ...dto.summary,
      rankingDistinguishable: distinct,
      outsidePreferredDetour: !preferred(usable[i]),
      tradeOff: !preferred(usable[i]) ? 'Longer alternative - outside your preferred detour limit'
        : buildTradeOff(dto, dtos[fastestIdx], dtos[safestIdx], highestIsUnique),
    },
  }));
  // Preference utility is separate from the environmental assessment.
  const priorities = req.userPrefs.priorities;
  const utilities = routes.map((route) => {
    if (!priorities) return undefined;
    const supported = usable[routes.indexOf(route)].scored.segments.filter((s) => s.assessmentAvailable);
    const supportedM = supported.reduce((n, s) => n + s.lengthM, 0);
    const values: Record<keyof typeof priorities, number | null> = {
      lights: indicatorValue(route, 'lights'), shops: indicatorValue(route, 'shops'),
      activity: indicatorValue(route, 'activity'), emergency: indicatorValue(route, 'emergency'),
      isolation: supportedM ? 1 - supported.filter((s) => s.score < 45).reduce((n, s) => n + s.lengthM, 0) / supportedM : null,
      duration: fastestS / Math.max(1, route.summary.durationS),
      distance: Math.min(...routes.map((r) => r.summary.distanceM)) / Math.max(1, route.summary.distanceM),
    };
    const keys = (Object.keys(priorities) as Array<keyof typeof priorities>).filter((k) => values[k] != null);
    const total = keys.reduce((sum, k) => sum + priorities[k], 0);
    return total ? keys.reduce((sum, k) => sum + priorities[k] * values[k]!, 0) / total : undefined;
  });
  if (priorities) {
    const order = utilities.flatMap((u, i) => u == null ? [] : [{ u, i }]).sort((a, b) => b.u - a.u);
    order.forEach(({ u, i }, rank) => {
      routes[i].summary.preferenceRank = rank + 1;
      routes[i].summary.preferenceUtility = Number((u * 100).toFixed(1));
    });
  }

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
  if (!bypassCache) await cacheSet(cacheKey, JSON.stringify({ ...payload, meta: { ...payload.meta, took: 0 } }), 600);
  // Plan §11.1: `GET /routes/:routeId` must keep working after the 10-minute
  // recommendation cache expires. Archival is best-effort so a storage hiccup
  // never breaks the core recommend call.
  try {
    if (!bypassCache) await archiveRouteDetails(payload.routes, {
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

function norm(v: number, min: number, max: number): number {
  return max > min ? (v - min) / (max - min) : 0;
}

function dedupeByIdentity(evaluated: Evaluated[]): Evaluated[] {
  const kept: Evaluated[] = [];
  for (const e of [...evaluated].sort((a, b) => a.candidate.durationS - b.candidate.durationS)) {
    const dup = kept.some((k) => routeOverlap(k.candidate.geometry, e.candidate.geometry) > 0.85);
    if (!dup) kept.push(e);
  }
  return kept;
}

function buildRouteDto(e: Evaluated, byIndex: Evaluated[], mode: Mode): RouteOptionDto {
  const o = e.scored;
  const indicatorOutput: Record<string, unknown> = {};
  const keys = Object.keys(o.segments[0]?.indicators ?? {});
  const totalLen = Math.max(1, o.segments.reduce((s, x) => s + x.lengthM, 0));
  for (const k of keys) {
    const supported = o.segments.filter((seg) => {
      const i = seg.indicators[k as keyof typeof seg.indicators];
      return i && (i.weight ?? 0) > 0;
    });
    const supportedLength = supported.reduce((sum, seg) => sum + seg.lengthM, 0);
    const lengthWeighted = supportedLength ? supported.reduce(
      (acc, seg) => acc + (seg.indicators[k as keyof typeof seg.indicators]?.score ?? 0) * seg.lengthM, 0) / supportedLength : 0;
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
      coverage: round2(supportedLength / totalLen),
      evidenceStatus: supportedLength ? base.evidenceStatus : 'missing',
      source: base.source ?? base.basis,
      updatedAt: base.updatedAt ?? null,
      weight: round2(o.segments.reduce((n, s) => n + (ind(s, k)?.weight ?? 0) * s.lengthM, 0) / totalLen),
      contribution: round2(o.segments.reduce((n, s) => n + (ind(s, k)?.contribution ?? 0) * s.lengthM, 0) / totalLen),
      confidenceContribution: round2(o.segments.reduce((n, s) => n + (ind(s, k)?.confidenceContribution ?? 0) * s.lengthM, 0) / totalLen),
      missingReason: supportedLength < totalLen ? 'Evidence is unavailable on some or all stretches.' : null,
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
      assessmentAvailable: o.assessmentAvailable,
      uncertainty: sensitivityBand(o.score, o.confidence, o.assessmentAvailable),
      tradeOff: fastestSum(e, fastest),
    },
    geometry: { type: 'LineString', coordinates: e.candidate.geometry as number[][] },
    maneuvers: e.candidate.maneuvers,
    indicators: indicatorOutput,
    segments: o.segments.map((seg) => ({
      segId: seg.index + 1,
      startM: seg.startM,
      endM: seg.endM,
      score: seg.score,
      confidence: seg.confidence,
      assessmentAvailable: seg.assessmentAvailable,
      evidenceCoverage: seg.evidenceCoverage,
      trace: seg.trace,
      indicators: seg.indicators,
      warnings: seg.warnings,
    })),
    warnings: o.warnings,
    explanation: {
      evidenceCoverage: Object.fromEntries(['lights','shops','activity','community','emergency','cameras'].map(key => {
        const lengths: Record<string, number> = {};
        for (const segment of o.segments) {
          const status = ind(segment,key)?.evidenceStatus ?? 'missing';
          lengths[status] = (lengths[status] ?? 0) + segment.lengthM;
        }
        return [key, Object.fromEntries(Object.entries(lengths).map(([status, length]) => [status, round2(length / totalLen)]))];
      })),
      baseScore: o.baseScore, riskPenalty: o.riskPenalty, darkPenalty: o.darkPenalty,
      endpointPenalty: o.endpointPenalty, cappedByLowData: o.cappedByLowData,
      strongestSegments: [...o.segments].filter((s) => s.assessmentAvailable).sort((a, b) => b.score - a.score).slice(0, 3).map((s) => s.index + 1),
      weakestSegments: [...o.segments].filter((s) => s.assessmentAvailable).sort((a, b) => a.score - b.score).slice(0, 3).map((s) => s.index + 1),
    },
    dataHealth: {
      streetlightProvenance: mostCommonLightsProvenance(o),
      notes: getEnv().placesConfigured
        ? 'Google Maps Places is queried on sampled stretches. Other stretches use available local data; check warnings and per-stretch sources. Fresh place data is not archived.'
        : 'Per-segment data provenance and decision traces in route details.',
    },
  };
}

function indicatorValue(route: RouteOptionDto, key: string): number | null {
  const ind = route.indicators[key] as { score?: number; status?: string } | undefined;
  return ind && ind.status !== 'unknown' && ind.status !== 'limited_data' && ind.status !== 'daytime_not_applicable'
    ? (ind.score ?? 0) / 100 : null;
}

function fastestSum(e: Evaluated, fastest: Evaluated): string {
  const extraS = Math.max(0, e.candidate.durationS - fastest.candidate.durationS);
  if (extraS < 30) return 'is among the fastest options';
  return `+${Math.round(extraS / 60)} min vs fastest`;
}

function buildTradeOff(dto: RouteOptionDto, fastest: RouteOptionDto, safest: RouteOptionDto, distinct: boolean): string {
  const extra = Math.max(0, dto.summary.durationS - fastest.summary.durationS);
  const delta = dto.summary.safetyScore - fastest.summary.safetyScore;
  let text = '';
  if (extra > 30) text += `+${Math.round(extra / 60)} min over fastest`;
  if (delta !== 0) {
    text += text ? ', ' : '';
    text += `${delta > 0 ? '+' : ''}${delta} night activity points vs fastest`;
  }
  if (dto === safest && distinct) text += text ? ' — highest activity estimate' : 'highest activity estimate';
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
  const bucket = `${Math.floor(ist.getTime() / 60000)}`;
  return `rec:evidence-v19:${req.mode}:${req.vehicleType ?? 'default'}:${req.avoidSteps === true}:${round(req.origin)}:${round(req.destination)}:${bucket}:${req.userPrefs.safetyVsTime}:${JSON.stringify(req.userPrefs.priorities ?? null)}`;
}

/**
 * Stable id over the full geometry so `GET /routes/:routeId` cannot collide
 * when two candidates share a starting vertex.
 */
function routeIdFor(e: Evaluated, mode: Mode): string {
  return `rt_${createHash('sha256')
    .update(getEnv().placesConfigured ? 'night-activity-v1-cameras-google-live' : 'night-activity-v1-cameras-local')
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
