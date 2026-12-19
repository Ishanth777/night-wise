import {
  activityPrior, communityPrior, emergencyPrior, lightsPrior, roadQualityPrior, shopsPrior,
} from './priors.js';
import { aggregateRoute } from './aggregate.js';
import {
  normalizeActivity, normalizeCameras, normalizeEmergency, normalizeLights, normalizeReports, normalizeRoadQuality, normalizeShops,
} from './normalizers/index.js';
import type {
  IndicatorKey, IndicatorOutput, RouteScoreOutput, ScoringContext, SegmentInput, SegmentOutput,
} from './types.js';
import { SCORING } from '../config/scoring.js';
import { clamp01 } from './util.js';

/**
 * Safety Scoring Engine (plan §9) — PURE module, zero I/O, zero DB.
 * Inputs are prepared corridor data; output is scores + decision trace.
 * Unit-tested against golden fixtures (plan §9.5 + Appendix B).
 */
export function scoreSegments(input: SegmentInput[], ctx: ScoringContext): {
  segments: SegmentOutput[];
  lightCoverage: Array<number | null>;
} {
  const cfg = SCORING.modes[ctx.mode];
  // Business hours and activity priors are IST wall-clock (plan FR-105).
  const hour = new Date(ctx.at.getTime() + 5.5 * 3600e3).getUTCHours();
  const segments: SegmentOutput[] = [];
  const lightCoverage: Array<number | null> = [];
  let startM = 0;

  for (const seg of input) {
    const keys: IndicatorKey[] = ['lights', 'shops', 'activity', 'community', 'emergency', 'road_quality', 'cameras'];

    // --- normalize each indicator from raw data ---
    const lightsN = ctx.darkHours
      ? normalizeLights(seg.lights, { verified: seg.lights?.provenance === 'verified' })
      : { value: 0, conf: 0, status: 'daytime_not_applicable' as const, basis: 'daytime_ignored', details: {} };
    const shopsN = normalizeShops(seg.shops, {
      corridor: cfg.corridor, saturation: cfg.saturation, hour, at: ctx.at,
    }, (cat, h) => categoryOpenPrior(cat, h));
    const activityN = normalizeActivity(seg.activity);
    const reportsN = normalizeReports(seg.reports, {
      now: ctx.at, tauDays: SCORING.decline.reportTauDays, capRaw: SCORING.decline.reportCapRaw,
    });
    const emergencyN = normalizeEmergency(seg.emergency);
    const camerasN = normalizeCameras(seg.cameras ?? (seg.emergency ? {
      nearestM: seg.emergency.nearestCameraM ?? null, provenance: seg.emergency.provenance,
    } : null));
    const roadQN = normalizeRoadQuality(seg.roadQuality);

    const raw = {
      lights: lightsN, shops: shopsN, activity: activityN,
      community: reportsN, emergency: emergencyN, road_quality: roadQN, cameras: camerasN,
    };

    // Score only usable evidence. Confidence describes the full configured
    // evidence space, including missing indicators, and never changes the value.
    const indicators: Partial<Record<IndicatorKey, IndicatorOutput>> = {};
    const usedPriors: Record<string, number> = {};
    const confidences: Record<string, number> = {};
    const rawCounts: Record<string, number> = {
      segments: 1,
      lights: seg.lights?.count ?? 0,
      shops: seg.shops?.total ?? 0,
      reports: seg.reports?.length ?? 0,
    };

    for (const k of keys) {
      const cfgWeight = cfg.weights[k];
      if (!cfgWeight || cfgWeight <= 0) continue;

      if (!ctx.darkHours && k === 'lights') {
        indicators[k] = {
          score: 0,
          raw: 0,
          conf: 0,
          prior: 0,
          status: 'daytime_not_applicable',
          basis: 'daytime_ignored',
          details: {},
        };
        usedPriors[k] = 0;
        confidences[k] = 0;
        continue;
      }

      const priorVal = priorFor(k, ctx.mode, seg.highwayClass, hour);
      const n = raw[k];
      if (!n) continue;
      const conf = clamp01(n.conf);
      indicators[k] = {
        score: n.value,
        raw: n.value,
        conf,
        prior: Math.round(priorVal),
        status: n.status,
        basis: n.basis,
        details: n.details,
      };
      usedPriors[k] = 0;
      confidences[k] = conf;
    }

    const isAvailable = (k: IndicatorKey): boolean => {
      if (!ctx.darkHours && k === 'lights') return false;
      const ind = indicators[k];
      if (!ind) return false;
      return ind.status !== 'unknown' && ind.status !== 'limited_data' && ind.status !== 'daytime_not_applicable' && ind.conf > 0;
    };

    const availableKeys = keys.filter((k) => (cfg.weights[k] ?? 0) > 0 && isAvailable(k));
    const missingKeys = keys.filter((k) => (cfg.weights[k] ?? 0) > 0 && (ctx.darkHours || k !== 'lights') && !isAvailable(k));
    const activeKeys = availableKeys;

    let wSum = 0;
    const weighted: Array<{ k: IndicatorKey; w: number; s: number }> = [];
    for (const k of activeKeys) {
      const w = cfg.weights[k];
      if (!w || !(k in indicators)) continue;
      weighted.push({ k, w, s: indicators[k]!.score });
      wSum += w;
    }
    let score = 0;
    if (wSum > 0) {
      for (const e of weighted) score += (e.w / wSum) * e.s;
    }
    const configuredWeight = keys.reduce((sum, k) => sum + (indicators[k] && (ctx.darkHours || k !== 'lights') ? cfg.weights[k] ?? 0 : 0), 0);
    for (const k of keys) {
      const ind = indicators[k];
      if (!ind) continue;
      const weight = isAvailable(k) && wSum > 0 ? (cfg.weights[k] ?? 0) / wSum : 0;
      ind.weight = Number(weight.toFixed(6));
      ind.contribution = Number((weight * ind.raw).toFixed(3));
      ind.confidenceContribution = Number(((cfg.weights[k] ?? 0) / (configuredWeight || 1) * ind.conf).toFixed(4));
      ind.source = ind.basis;
      ind.updatedAt = k === 'lights' ? seg.lights?.updatedAt ?? null
        : k === 'shops' ? seg.shops?.updatedAt ?? null
        : k === 'community' ? (ind.details?.updatedAt as string | null) ?? null : null;
      ind.evidenceStatus = ind.status === 'daytime_not_applicable' ? 'not_applicable'
        : k === 'community' && Number(ind.details?.conflicting ?? 0) > 0 ? 'conflicting'
        : !isAvailable(k) ? 'missing'
        : k === 'lights' && (seg.lights?.maxAgeDays ?? 0) > SCORING.decline.freshness.lights ? 'stale'
        : k === 'shops' && seg.shops?.updatedAt &&
          (ctx.at.getTime() - Date.parse(seg.shops.updatedAt)) / 86400e3 > SCORING.decline.freshness.shopsDays ? 'stale'
        : k === 'activity' || ind.basis.includes('model_est') ? 'inferred' : 'observed';
      if (ind.evidenceStatus === 'missing' || ind.evidenceStatus === 'not_applicable') {
        ind.missingReason = ind.evidenceStatus === 'not_applicable'
          ? 'Street lighting is excluded during daylight.'
          : `No usable evidence: ${ind.basis.replaceAll('_', ' ')}.`;
      }
    }

    const coverageRatio = indicators.lights?.details?.coverageRatio as number | undefined;
    lightCoverage.push(typeof coverageRatio === 'number' &&
      (seg.lights?.provenance === 'official' || seg.lights?.provenance === 'verified') ? coverageRatio : null);

    const segScore = Math.round(score);
    const configuredKeys = keys.filter((k) => (cfg.weights[k] ?? 0) > 0 && (ctx.darkHours || k !== 'lights') && k in indicators);
    const segConf = configuredWeight > 0
      ? configuredKeys.reduce((acc, k) => acc + (cfg.weights[k] ?? 0) * confidences[k], 0) / configuredWeight
      : 0;

    segments.push({
      id: seg.id,
      index: seg.index,
      startM,
      endM: startM + seg.lengthM,
      lengthM: seg.lengthM,
      score: segScore,
      confidence: Number(segConf.toFixed(2)),
      assessmentAvailable: availableKeys.length > 0,
      evidenceCoverage: configuredWeight > 0 ? Number((wSum / configuredWeight).toFixed(4)) : 0,
      indicators,
      warnings: buildSegmentWarnings(seg, indicators, segScore, ctx.darkHours, availableKeys.length > 0 ? missingKeys : []),
      trace: { rawCounts, usedPriors, confidences },
    });
    startM += seg.lengthM;
  }
  return { segments, lightCoverage };
}

export function scoreRoute(input: SegmentInput[], ctx: ScoringContext): RouteScoreOutput {
  const { segments, lightCoverage } = scoreSegments(input, ctx);

  const agg = aggregateRoute(segments, { mode: ctx.mode, lightCoverageBySegment: lightCoverage, darkHours: ctx.darkHours });

  // ---- confidence: length-weighted mean of segment confidences ----
  const totalLen = segments.reduce((s, x) => s + x.lengthM, 0) || 1;
  const confidence = Number(
    (segments.reduce((s, x) => s + x.confidence * x.lengthM, 0) / totalLen).toFixed(2),
  );

  // ---- warnings aggregation ----
  const warnings = new Set<string>();
  for (const s of segments) for (const w of s.warnings) warnings.add(w);

  // ---- low-data cap (plan §9.8): silence ≠ safety ----
  let cappedByLowData = false;
  const relevant = segments.filter((s) => !s.assessmentAvailable || (s.evidenceCoverage ?? 1) < 0.2);
  const voidLen = relevant.reduce((s, x) => s + x.lengthM, 0);
  const fraction = voidLen / totalLen;
  if (fraction >= SCORING.caps.lowDataMinFraction) {
    warnings.add('low_data_void_stretch');
    if (agg.score > SCORING.caps.lowDataCapScore) {
      cappedByLowData = true;
      agg.score = SCORING.caps.lowDataCapScore;
    }
  }

  return {
    assessmentAvailable: segments.some((s) => s.assessmentAvailable),
    baseScore: agg.baseScore,
    riskPenalty: agg.riskPenalty,
    darkPenalty: agg.darkPenalty,
    endpointPenalty: agg.endpointPenalty,
    cappedByLowData,
    score: agg.score,
    confidence,
    segments,
    warnings: [...warnings],
  };
}

function priorFor(
  k: IndicatorKey, mode: Parameters<typeof lightsPrior>[0], roadClass: SegmentInput['highwayClass'], hour: number,
): number {
  switch (k) {
    case 'lights': return lightsPrior(mode, roadClass, hour);
    case 'shops': return shopsPrior(mode, roadClass, hour);
    case 'activity': return activityPrior(mode, roadClass, hour);
    case 'community': return communityPrior(mode, roadClass, hour);
    case 'emergency': return emergencyPrior(mode, roadClass);
    case 'road_quality': return roadQualityPrior(mode, roadClass);
    case 'cameras': return SCORING.cameras.neutralPrior;
  }
}

function categoryOpenPrior(cat: string, hour: number): number {
  const entry = SCORING.shops.categoryOpenPrior[cat];
  if (!entry) return SCORING.shops.categoryOpenPrior.other?.default ?? 0.35;
  const byHour = entry.byHour;
  if (byHour && byHour[hour] != null) return byHour[hour];
  return entry.default;
}

export function isOpenPriorCategoryBound(cat: string): boolean {
  // A category is "strongly hour-bound" when its closed-hours prior is very high
  const entry = SCORING.shops.categoryOpenPrior[cat];
  if (!entry) return true;
  return (entry.default ?? 0) < 0.45;
}

function buildSegmentWarnings(
  seg: SegmentInput,
  indicators: Partial<Record<IndicatorKey, IndicatorOutput>>,
  score: number,
  darkHours: boolean,
  missingKeys: IndicatorKey[] = [],
): string[] {
  const warnings: string[] = [...(seg.warnings ?? [])];
  if (!darkHours) {
    warnings.push('daytime_lights_ignored');
  }
  if (missingKeys.length > 0) {
    warnings.push(`weights_redistributed:${missingKeys.join(',')}`);
  }
  const lights = indicators.lights;
  const shops = indicators.shops;

  if (darkHours && lights) {
    const measured = lights.details?.coverageRatio as number | undefined;
    const coverage = Number(measured ?? 0);
    if (typeof measured === 'number' && coverage <= 0.3 && seg.lengthM >= 150) {
      const darkLen = Math.round(seg.lengthM * (1 - coverage));
      warnings.push(darkLen >= 150 ? `dark_stretch_${darkLen}m` : 'dark_stretch');
    }
  }
  if (darkHours && (!lights || lights.conf < 0.5)) warnings.push('unverified_lighting');
  if (shops && shops.conf < 0.4) warnings.push('low_shop_data_confidence');
  if ((darkHours ? seg.lights == null : true) && seg.shops == null) warnings.push('low_data_confidence');
  if (score < 35) warnings.push('low_safety_segment');
  return warnings;
}
