/**
 * Geospatial Data Service (plan §7.1): corridor pulls for a candidate route.
 * One round-trip set of batched GiST-backed ST_DWithin queries per route.
 * Maps raw rows onto scoring/SegmentInput with explicit provenance.
 */
import type { PoolClient, Pool } from 'pg';
import { getPool } from '../db/pool.js';
import { HOUR_ACTIVITY_FACTOR, ROAD_CLASS_ACTIVITY_BASE, type Mode, type RoadClass } from '../config/scoring.js';
import {
  cellId, haversineM,
} from '../lib/geo.js';
import type {
  ActivityObservation, EmergencyObservation, LightObservation, ReportObservation, SegmentInput, ShopsObservation, ShopObservation,
} from '../scoring/types.js';
import log from '../lib/logger.js';
import type { GooglePlacesSession } from '../integrations/google-places.js';
import { enrichGoogleCorridor } from './google-corridor.service.js';

const SEG_SAMPLE_POINTS = 25;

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
  [i: number]: { count: number; verified: number; covered: number; sampled: number; maxGapM: number | null; provenance: 'verified' | 'osm' | 'model_est'; maxAgeDays: number | null };
}

/**
 * NOTE (plan §6.3 truth): streetlights table may be EMPTY (no public Bengaluru
 * dataset verified yet). This query then yields coverage 0.0 with provenance
 * 'model_est' and the engine falls back to class priors at low confidence —
 * honestly labeled via the decision trace (§9.8).
 */
async function lightsQuery(client: PoolClient, req: CorridorRequest): Promise<LightsRows> {
  const rad = req.lightRadiusM;
  const res = await client.query(
    `WITH s AS (SELECT i, g FROM seg_idx),
      -- First use the existing GiST geometry index to reduce the 196k-point
      -- inventory to the lights close to each route segment. The geography
      -- predicate then gives the exact metre-based result.
      near AS MATERIALIZED (
        SELECT s.i, s.g, l.geom, l.verified, l.source_updated_at,
               ST_LineLocatePoint(s.g, l.geom) AS fraction
        FROM s
        JOIN streetlights l
          ON l.geom && ST_Expand(s.g, $1 / 100000.0)
         AND ST_DWithin(l.geom::geography, s.g::geography, $1)
      ),
      per AS (
        SELECT s.i,
          count(n.geom)::int AS cnt,
          count(n.geom) FILTER (WHERE n.verified)::int AS verified,
          min(EXTRACT(epoch FROM (now() - n.source_updated_at)) / 86400.0)
            FILTER (WHERE n.source_updated_at IS NOT NULL) AS max_age,
          (SELECT coalesce(max(gap), 0) * ST_Length(s.g::geography)
             FROM (
               SELECT fraction - lag(fraction) OVER (ORDER BY fraction) AS gap
               FROM near WHERE i = s.i
             ) gaps) AS max_gap,
          (SELECT count(*) FROM (
             SELECT EXISTS (
               SELECT 1 FROM near n
               WHERE n.i = s.i
                 AND ST_DWithin(n.geom::geography,
                   ST_LineInterpolatePoint(s.g, series.n::float8 / $2)::geography, $1)
             ) AS lit
             FROM generate_series(0, $2) AS series(n)
           ) samples WHERE samples.lit) AS covered
        FROM s
        LEFT JOIN near n ON n.i = s.i
        GROUP BY s.i, s.g
      )
     SELECT i, cnt, verified, max_gap, covered, max_age FROM per`,
    [rad, SEG_SAMPLE_POINTS - 1],
  );

  const out: LightsRows = {};
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    const cnt = Number(row.cnt ?? 0);
    out[i] = {
      count: cnt,
      verified: Number(row.verified ?? 0),
      covered: cnt > 0 ? Math.round(Number(row.covered ?? 0)) : 0,
      sampled: SEG_SAMPLE_POINTS,
      maxGapM: cnt >= 2 && row.max_gap ? Number(row.max_gap) : null,
      provenance: cnt > 0
        ? (Number(row.verified ?? 0) > 0 ? 'verified' : 'model_est')
        : 'model_est',
      maxAgeDays: row.max_age != null ? Number(row.max_age) : null,
    };
  }
  // Fallback (plan §6.3 layer 1): no verified lamp-post points exist for
  // Bengaluru yet, so use the mapped OSM `lit` tag on the segment's dominant
  // road. This is real, attributable data — never a fabricated lamp post.
  //   lit=yes / 24/7  -> conservative 70% coverage, provenance 'osm'
  //   lit=no / down   -> 0% coverage, provenance 'osm' (a real negative signal)
  const tagRes = await client.query(
    `SELECT s.i,
       (SELECT r.lit_tag FROM roads r
        WHERE ST_Intersects(r.geom, s.g)
        ORDER BY ST_Length(ST_Intersection(r.geom, s.g)) DESC
        LIMIT 1) AS lit_tag
     FROM seg_idx s`,
    [],
  );
  for (const row of tagRes.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    if (!out[i] || out[i].count > 0) continue;
    const tag = row.lit_tag == null ? null : String(row.lit_tag);
    if (tag === 'yes' || tag === '24/7') {
      out[i] = {
        count: 0, verified: 0, covered: Math.round(SEG_SAMPLE_POINTS * 0.7),
        sampled: SEG_SAMPLE_POINTS, maxGapM: null,
        provenance: 'osm', maxAgeDays: null,
      };
    } else if (tag === 'no' || tag === 'down') {
      out[i] = {
        count: 0, verified: 0, covered: 0,
        sampled: SEG_SAMPLE_POINTS, maxGapM: null,
        provenance: 'osm', maxAgeDays: null,
      };
    }
  }
  return out;
}

// ---------------------------------------------------------------- shops

interface ShopsRows {
  [i: number]: { items: ShopObservation[]; total: number; hoursKnownCount: number; unknownCount: number; nearestOpenM: number | null };
}

async function shopsQuery(client: PoolClient, req: CorridorRequest): Promise<ShopsRows> {
  const atIso = req.at.toISOString();
  const res = await client.query(
    `SELECT s.i, sh.id, sh.name, sh.category, sh.hours_known, sh.hours,
            sh.source, sh.verified, sh.trust_rank,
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
    out[i] ??= { items: [], total: 0, hoursKnownCount: 0, unknownCount: 0, nearestOpenM: null };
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
    `SELECT s.i, r.severity, r.trust_score, r.created_at,
            ST_SnapToGrid(r.geom, 0.0009)::text AS cell
     FROM seg_idx s
     JOIN safety_reports r ON ST_DWithin(r.geom::geography, s.g::geography, 100)
     WHERE r.status = 'published'
       AND r.created_at >= now() - interval '90 days'`,
    [],
  );
  const out: ReportsRows = {};
  const now = Date.now();
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const i = Number(row.i);
    out[i] ??= [];
    out[i].push({
      severity: Number(row.severity ?? 3),
      trust: Number(row.trust_score ?? 0.5),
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

async function emergencyQuery(client: PoolClient, req: CorridorRequest): Promise<EmergencyRows> {
  const res = await client.query(
    `SELECT s.i,
            min(ST_Distance(e.geom::geography, s.g::geography)) FILTER (WHERE e.type='police') AS police_m,
            min(ST_Distance(e.geom::geography, s.g::geography)) FILTER (WHERE e.type='hospital') AS hospital_m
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
    const lightObs: LightObservation | null = lights[i]
      ? {
          count: lights[i].count,
          verifiedCount: lights[i].verified,
          estCount: Math.max(0, lights[i].count - lights[i].verified),
          sampledPoints: lights[i].sampled,
          coveredPoints: lights[i].covered,
          maxGapM: lights[i].maxGapM,
          provenance: lights[i].provenance,
          maxAgeDays: lights[i].maxAgeDays,
        }
      : null;
    const shopsObs: ShopsObservation | null = shops[i] ?? null;
    const hw = (roadByIndex[i]?.hw as RoadClass) ?? 'unknown';
    const roadBase = ROAD_CLASS_ACTIVITY_BASE[hw] ?? 0.35;
    const hourFactor = HOUR_ACTIVITY_FACTOR[hour] ?? 0.5;
    const shopBoost = shopsObs ? Math.min(0.25, shopsObs.total * 0.04) : 0;
    const activity: ActivityObservation = {
      // model prior (plan §6.4 estimate-plane; road class × hour-of-day + nearby shop density)
      prior: Math.min(1, roadBase * hourFactor + shopBoost),
      conf: shopsObs && shopsObs.total > 0 ? 0.6 : 0.45,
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

let poolRef: Pool | null = null;
void poolRef;
