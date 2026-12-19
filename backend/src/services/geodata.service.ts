/**
 * Geospatial Data Service (plan §7.1): corridor pulls for a candidate route.
 * One round-trip set of batched GiST-backed ST_DWithin queries per route.
 * Maps raw rows onto scoring/SegmentInput with explicit provenance.
 */
import type { PoolClient } from 'pg';
import { getPool } from '../db/pool.js';
import { HOUR_ACTIVITY_FACTOR, ROAD_CLASS_ACTIVITY_BASE, SCORING, type Mode, type RoadClass } from '../config/scoring.js';
import {
  haversineM,
} from '../lib/geo.js';
import type {
  ActivityObservation, EmergencyObservation, LightObservation, ReportObservation, SegmentInput, ShopsObservation, ShopObservation,
} from '../scoring/types.js';
import { buildLightObservation, type LightSample } from '../scoring/normalizers/lightsFromSamples.js';
import log from '../lib/logger.js';
import type { GooglePlacesSession } from '../integrations/google-places.js';
import { enrichGoogleCorridor } from './google-corridor.service.js';

const LIGHT_SAMPLE_STEP_M = SCORING.lights.sampleStepM;

export interface CorridorRequest {
  google?: GooglePlacesSession;
  googleRequestAllowance?: number;
  mode: Mode;
  /** ISO time string — evaluated in IST for open/closed (plan: IST wall clock) */
  at: Date;
  /** per-segment GeoJSON LineString coordinate arrays */
  segments: number[][][];
  lightRadiusM: number;
  corridorM: number;
}

export async function corridorData(req: CorridorRequest): Promise<SegmentInput[]> {
  const pool = getPool();
  const client = await pool.connect();
  let inputs: SegmentInput[];
  try {
    const segs = req.segments.map((c) => ({
      geojson: JSON.stringify({ type: 'LineString', coordinates: c }),
    }));

    // 1 - batch insert segments + critical road class (majority intersecting road class)
    await client.query(
      'CREATE TEMP TABLE IF NOT EXISTS seg_idx (i int primary key, g geometry(LineString,4326), hw text, road_props jsonb)',
      [],
    );
    // Existing pooled connections can retain their temporary table from a
    // request handled before a deployment. Make the shape forward-compatible.
    await client.query('ALTER TABLE seg_idx ADD COLUMN IF NOT EXISTS road_props jsonb', []);
    await client.query('TRUNCATE seg_idx', []);
    for (let i = 0; i < segs.length; i++) {
      await client.query(
        `INSERT INTO seg_idx (i, g, hw, road_props)
         VALUES ($1,
           ST_GeomFromGeoJSON($2),
           COALESCE((SELECT r.class FROM roads r
             WHERE ST_Intersects(r.geom, ST_GeomFromGeoJSON($2))
             ORDER BY ST_Length(ST_Intersection(r.geom, ST_GeomFromGeoJSON($2))) DESC
             LIMIT 1), 'unknown'),
           (SELECT r.props FROM roads r
             WHERE ST_Intersects(r.geom, ST_GeomFromGeoJSON($2))
             ORDER BY ST_Length(ST_Intersection(r.geom, ST_GeomFromGeoJSON($2))) DESC
             LIMIT 1))`,
        [i, segs[i].geojson],
      );
    }

    const tq = Date.now();
    const times: Record<string, number> = {};
    const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
      const t = Date.now();
      const v = await fn();
      times[name] = Date.now() - t;
      return v;
    };
    const lights = await timed('lights', () => lightsQuery(client, req));
    const shops = await timed('shops', () => shopsQuery(client, req));
    const reports = await timed('reports', () => reportsQuery(client, req));
    const emergency = await timed('emergency', () => emergencyQuery(client, req));
    const roadRows = await timed('road_tags', async () => {
      const res = await client.query(`SELECT i, hw, road_props FROM seg_idx`, []);
      const m: Record<number, { hw: string; props: Record<string, string> }> = {};
      for (const r of res.rows as Array<{ i: string; hw: string; road_props: Record<string, string> | null }>) {
        m[Number(r.i)] = { hw: r.hw, props: r.road_props ?? {} };
      }
      return m;
    });

    log.debug({ segments: segs.length, ms: Date.now() - tq, times }, 'corridor queries done');
    await client.query('DROP TABLE IF EXISTS seg_idx');
    inputs = buildSegmentInputs(segs, req, lights, shops, reports, emergency, roadRows);
  } finally {
    client.release();
  }
  return req.google ? enrichGoogleCorridor(inputs, req.segments, req.corridorM, req.at,
    req.google, req.googleRequestAllowance ?? 3) : inputs;
}

// ------------------------------------------------------------- lights

interface LightsRows {
  [i: number]: LightObservation | null;
}

async function lightsQuery(client: PoolClient, req: CorridorRequest): Promise<LightsRows> {
  const rad = req.lightRadiusM;
  const res = await client.query(
    `WITH s AS (
        SELECT i, g, greatest(1, ceil(ST_Length(g::geography) / $2)::int) AS steps
        FROM seg_idx
      ), sample_points AS (
        SELECT s.i, series.n AS sample_idx,
               ST_LineInterpolatePoint(s.g, series.n::float8 / s.steps) AS point_geom
        FROM s CROSS JOIN LATERAL generate_series(0, s.steps) AS series(n)
      ), coverage_samples AS (
        SELECT p.i, p.sample_idx, p.point_geom,
          EXISTS (
            SELECT 1 FROM streetlight_coverage c
            WHERE c.geom && p.point_geom AND ST_Intersects(c.geom, p.point_geom)
          ) OR EXISTS (
            SELECT 1 FROM lighting_audits a
            WHERE a.observed_at > now() - interval '180 days'
              AND ST_DWithin(a.geom::geography, p.point_geom::geography, 15)
          ) AS in_coverage
        FROM sample_points p
      ), measured_samples AS (
        SELECT c.i, c.sample_idx, c.in_coverage, nearest.distance_m
        FROM coverage_samples c
        LEFT JOIN LATERAL (
          SELECT distance_m FROM (
            SELECT ST_Distance(l.geom::geography, c.point_geom::geography) AS distance_m
            FROM streetlights l
            WHERE c.in_coverage
              AND ST_DWithin(l.geom::geography, c.point_geom::geography, $1)
              AND COALESCE((SELECT a.condition FROM lighting_audits a
                WHERE a.observed_at > now() - interval '180 days'
                  AND ST_DWithin(a.geom::geography, l.geom::geography, 10)
                ORDER BY a.observed_at DESC, a.id DESC LIMIT 1), 'working') <> 'out'
            UNION ALL
            SELECT ST_Distance(a.geom::geography, c.point_geom::geography)
            FROM lighting_audits a
            WHERE a.condition='working' AND a.observed_at > now() - interval '180 days'
              AND ST_DWithin(a.geom::geography, c.point_geom::geography, 15)
              AND NOT EXISTS (SELECT 1 FROM lighting_audits newer
                WHERE ST_DWithin(newer.geom::geography, a.geom::geography, 10)
                  AND (newer.observed_at, newer.id) > (a.observed_at, a.id))
          ) distances ORDER BY distance_m LIMIT 1
        ) nearest ON TRUE
      ), sample_rollup AS (
        SELECT i, json_agg(json_build_object(
          'inCoverage', in_coverage,
          'nearestLightM', distance_m
        ) ORDER BY sample_idx) AS samples
        FROM measured_samples GROUP BY i
      ), segment_lights AS (
        SELECT s.i, count(l.id)::int AS light_count,
          min(l.source_updated_at) AS oldest_updated_at,
          max(EXTRACT(epoch FROM (now() - l.source_updated_at)) / 86400.0)
            FILTER (WHERE l.source_updated_at IS NOT NULL) AS max_age_days
        FROM seg_idx s
        LEFT JOIN streetlights l
          ON l.geom && ST_Expand(s.g, $1 / 100000.0)
         AND ST_DWithin(l.geom::geography, s.g::geography, $1)
        GROUP BY s.i
      ), road_lit AS (
        SELECT s.i, (
          SELECT r.lit_tag FROM roads r
          WHERE ST_Intersects(r.geom, s.g)
          ORDER BY ST_Length(ST_Intersection(r.geom, s.g)) DESC
          LIMIT 1
        ) AS lit_tag
        FROM seg_idx s
      )
      SELECT r.i, r.samples, l.light_count, l.max_age_days, l.oldest_updated_at, road_lit.lit_tag
      FROM sample_rollup r
      JOIN segment_lights l USING (i)
      JOIN road_lit USING (i)`,
    [rad, LIGHT_SAMPLE_STEP_M],
  );

  const out: LightsRows = {};
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    const samples = Array.isArray(row.samples) ? row.samples as LightSample[] : [];
    let currentGapM = 0;
    let maxGapM = 0;
    for (const sample of samples) {
      if (sample.inCoverage && sample.nearestLightM == null) {
        currentGapM += LIGHT_SAMPLE_STEP_M;
        maxGapM = Math.max(maxGapM, currentGapM);
      } else {
        currentGapM = 0;
      }
    }
    const official = buildLightObservation(samples, {
      radiusM: rad,
      lightCount: Number(row.light_count ?? 0),
      maxGapM: maxGapM || null,
      provenance: 'official',
      maxAgeDays: row.max_age_days == null ? null : Number(row.max_age_days),
      updatedAt: row.oldest_updated_at == null ? null : new Date(String(row.oldest_updated_at)).toISOString(),
    });
    out[i] = official ?? osmLightObservation(row.lit_tag == null ? null : String(row.lit_tag), samples.length);
  }
  return out;
}

function osmLightObservation(tag: string | null, sampleCount: number): LightObservation | null {
  const normalized = tag?.toLowerCase();
  if (normalized !== 'yes' && normalized !== '24/7' && normalized !== 'no' && normalized !== 'down') return null;
  const coveredPoints = normalized === 'yes' || normalized === '24/7'
    ? Math.round(sampleCount * 0.7)
    : 0;
  return {
    count: 0,
    verifiedCount: 0,
    estCount: 0,
    sampledPoints: sampleCount,
    coveredPoints,
    maxGapM: null,
    provenance: 'osm',
    maxAgeDays: null,
  };
}

// ---------------------------------------------------------------- shops

interface ShopsRows {
  [i: number]: { items: ShopObservation[]; total: number; hoursKnownCount: number; unknownCount: number; nearestOpenM: number | null; updatedAt: string | null };
}

async function shopsQuery(client: PoolClient, req: CorridorRequest): Promise<ShopsRows> {
  const atIso = req.at.toISOString();
  const res = await client.query(
    `SELECT s.i, sh.id, sh.name, sh.category, sh.hours_known, sh.hours,
            sh.source, sh.verified, sh.trust_rank, sh.source_updated_at,
            ST_Distance(sh.geom::geography, s.g::geography) AS dist_m,
            CASE WHEN sh.hours_known THEN hours_open_at(sh.hours, $2) ELSE NULL END AS open_now
     FROM seg_idx s
     JOIN LATERAL (
       SELECT * FROM shops x
       WHERE x.geom && ST_Expand(s.g, $3::float8)
         AND ST_DWithin(x.geom::geography, s.g::geography, $1)
       ORDER BY ST_Distance(x.geom, s.g) ASC LIMIT 40
     ) sh ON true`,
    [req.corridorM, atIso, req.corridorM / 111320.0],
  );

  const out: ShopsRows = {};
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    out[i] ??= { items: [], total: 0, hoursKnownCount: 0, unknownCount: 0, nearestOpenM: null, updatedAt: null };
    if (row.source_updated_at != null) {
      const timestamp = new Date(String(row.source_updated_at)).toISOString();
      if (out[i].updatedAt == null || timestamp < out[i].updatedAt!) out[i].updatedAt = timestamp;
    }
    const openNow = row.open_now;
    const hoursKnown = Boolean(row.hours_known);
    out[i].items.push({
      category: String(row.category),
      open: hoursKnown ? (openNow === true ? true : openNow === false ? false : null) : null,
      hoursProvenance: hoursKnown ? (row.source === 'google' ? 'google' : 'osm') : 'model_est',
      weight: 1,
      distanceToRouteM: Number(row.dist_m ?? 0),
    });
    out[i].total += 1;
    if (hoursKnown) {
      out[i].hoursKnownCount += 1;
      if (openNow === true) {
        const d = Number(row.dist_m);
        out[i].nearestOpenM = out[i].nearestOpenM == null ? d : Math.min(out[i].nearestOpenM, d);
      }
    } else {
      out[i].unknownCount += 1;
    }
  }
  return out;
}

// -------------------------------------------------------------- reports

interface ReportsRows {
  [i: number]: ReportObservation[];
}

async function reportsQuery(client: PoolClient, req: CorridorRequest): Promise<ReportsRows> {
  const res = await client.query(
    `SELECT s.i, r.severity, r.trust_score, r.created_at, r.updated_at, r.verification_status, r.conflict_flag,
            ST_SnapToGrid(r.geom, 0.0009)::text AS cell
     FROM seg_idx s
     JOIN safety_reports r ON ST_DWithin(r.geom::geography, s.g::geography, 100)
     WHERE r.status = 'published'
       AND r.kind <> 'crowd_safe'
       AND (r.expires_score_at IS NULL OR r.expires_score_at > $1::timestamptz)
       AND r.created_at <= $1::timestamptz
       AND r.created_at >= $1::timestamptz - interval '90 days'`,
    [req.at.toISOString()],
  );
  const out: ReportsRows = {};
  const now = req.at.getTime();
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    out[i] ??= [];
    out[i].push({
      severity: Number(row.severity ?? 3),
      trust: Number(row.trust_score ?? 0.5),
      verified: row.verification_status === 'verified',
      conflicting: row.conflict_flag === true || row.verification_status === 'conflicting',
      updatedAt: new Date(String(row.updated_at ?? row.created_at)).toISOString(),
      ageHours: (now - Date.parse(String(row.created_at))) / 3600e3,
      cell: String(row.cell).slice(0, 24),
    });
  }
  return out;
}

// ------------------------------------------------------------ emergency

interface EmergencyRows {
  [i: number]: EmergencyObservation;
}

async function emergencyQuery(client: PoolClient, _req: CorridorRequest): Promise<EmergencyRows> {
  const res = await client.query(
    `SELECT s.i,
            min(ST_Distance(e.geom::geography, s.g::geography)) FILTER (WHERE e.type='police') AS police_m,
            min(ST_Distance(e.geom::geography, s.g::geography)) FILTER (WHERE e.type='hospital') AS hospital_m,
            min(ST_Distance(e.geom::geography, s.g::geography)) FILTER (WHERE e.type='cctv') AS camera_m
     FROM seg_idx s
     JOIN emergency_locations e ON ST_DWithin(e.geom::geography, s.g::geography, 2000)
     GROUP BY s.i`,
    [],
  );
  const out: EmergencyRows = {};
  for (const row of res.rows as Array<Record<string, unknown>>) {
    out[Number(row.i)] = {
      nearestPoliceM: row.police_m != null ? Math.round(Number(row.police_m)) : null,
      nearestHospitalM: row.hospital_m != null ? Math.round(Number(row.hospital_m)) : null,
      nearestCameraM: row.camera_m != null ? Math.round(Number(row.camera_m)) : null,
      provenance: 'osm',
    };
  }
  return out;
}

// ------------------------------------------------------------- assemble

function buildSegmentInputs(
  segs: Array<{ geojson: string }>,
  req: CorridorRequest,
  lights: LightsRows,
  shops: ShopsRows,
  reports: ReportsRows,
  emergency: EmergencyRows,
  roadByIndex: Record<number, { hw: string; props: Record<string, string> }> = {},
): SegmentInput[] {
  const hour = istHour(req.at);
  const out: SegmentInput[] = [];
  let running = 0;
  for (let i = 0; i < segs.length; i++) {
    const coords = req.segments[i];
    const lengthM = polylineLengthM(coords);
    const lightObs: LightObservation | null = lights[i] ?? null;
    const shopsObs: ShopsObservation | null = shops[i] ?? null;
    const hw = (roadByIndex[i]?.hw as RoadClass) ?? 'unknown';
    const roadBase = ROAD_CLASS_ACTIVITY_BASE[hw] ?? 0.35;
    const hourFactor = HOUR_ACTIVITY_FACTOR[hour] ?? 0.5;
    const shopBoost = shopsObs ? Math.min(0.25, shopsObs.total * 0.04) : 0;
    const activity: ActivityObservation = {
      // model prior (plan §6.4 estimate-plane; road class × hour-of-day + nearby shop density)
      prior: Math.min(1, roadBase * hourFactor + shopBoost),
      conf: shopsObs && shopsObs.total > 0 ? 0.72 : 0.55,
      provenance: 'model_est',
    };
    const reportsObs: ReportObservation[] = reports[i] ?? [];
    const emergencyObs: EmergencyObservation | null = emergency[i] ?? null;

    out.push({
      id: `seg_${i}_${Math.round(running)}`,
      index: i,
      lengthM: Math.round(lengthM),
      highwayClass: (roadByIndex[i]?.hw as RoadClass) ?? 'unknown',
      lights: lightObs,
      shops: shopsObs,
      activity,
      reports: reportsObs,
      emergency: emergencyObs,
      roadQuality: roadQualityFromOsm(roadByIndex[i]?.props ?? {}),
    });
    running += lengthM;
  }
  return out;
}

/**
 * OSM only records surface/smoothness for part of the network. Return null
 * when both are absent so the scoring engine clearly reports limited data
 * instead of treating its road-class prior as a real road-condition reading.
 */
function roadQualityFromOsm(props: Record<string, string>) {
  const surface = props.surface?.toLowerCase();
  const smoothness = props.smoothness?.toLowerCase();
  if (!surface && !smoothness) return null;

  const surfaceScore: Record<string, number> = {
    asphalt: 0.9,
    concrete: 0.88,
    paved: 0.82,
    paving_stones: 0.68,
    cobblestone: 0.48,
    compacted: 0.45,
    fine_gravel: 0.38,
    gravel: 0.28,
    unpaved: 0.25,
    ground: 0.2,
    dirt: 0.16,
    earth: 0.16,
    sand: 0.1,
    mud: 0.05,
  };
  const smoothnessScore: Record<string, number> = {
    excellent: 1,
    good: 0.85,
    intermediate: 0.65,
    bad: 0.4,
    very_bad: 0.25,
    horrible: 0.12,
    very_horrible: 0.06,
    impassable: 0,
  };
  const values = [
    surface == null ? undefined : surfaceScore[surface],
    smoothness == null ? undefined : smoothnessScore[smoothness],
  ].filter((value): value is number => value != null);
  if (values.length === 0) return null;

  return {
    score: values.reduce((sum, value) => sum + value, 0) / values.length,
    // An OSM tag is useful but not a recent engineering inspection.
    conf: values.length === 2 ? 0.65 : 0.5,
    provenance: 'osm' as const,
  };
}

/** IST local hour (plan: business hours compare IST wall-clock). */
export function istHour(at: Date): number {
  // Epoch + 5.5 h, read as UTC — independent of the server's local timezone.
  return new Date(at.getTime() + 5.5 * 3600e3).getUTCHours();
}

function polylineLengthM(coords: number[][]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) {
    d += haversineM([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]);
  }
  return d;
}
