/**
 * Imports the supplied BBMP streetlight inventory and 0.0025-degree coverage
 * grid. The job is re-runnable: poles upsert by (zone, pole_id), grid cells by
 * their lower-left coordinate and cell size. It does not perform I/O from the
 * scoring engine.
 */
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import '../config/env.js';
import { getPool } from '../db/pool.js';

const defaultLights = fileURLToPath(new URL('../../data/Bengaluru_streetlights_clean.csv.gz', import.meta.url));
const defaultCoverage = fileURLToPath(new URL('../../data/Streetlight coverage cells.csv', import.meta.url));
const lightsFile = path.resolve(process.env.STREETLIGHTS_CSV_GZ_PATH ?? defaultLights);
const coverageFile = path.resolve(process.env.STREETLIGHT_COVERAGE_CSV_PATH ?? defaultCoverage);
const BATCH_SIZE = 1000;

interface PoleRow {
  poleId: string;
  zone: string;
  lat: number;
  lon: number;
  lampType: string | null;
  wattageW: number | null;
  nLights: number | null;
  roadCat: string | null;
  colocCount: number | null;
}

interface CellRow {
  latMin: number;
  lonMin: number;
  size: number;
  poleCount: number;
}

export async function ingestStreetlightDataset(): Promise<{
  poles: number;
  coverageCells: number;
  duplicatePoleRows: number;
}> {
  const poles: PoleRow[] = [];
  const poleKeys = new Set<string>();
  let duplicatePoleRows = 0;
  for await (const row of csvRows(lightsFile, true)) {
    const pole = poleFromRow(row);
    if (!pole) continue;
    const key = `${pole.zone}\u0000${pole.poleId}`;
    if (poleKeys.has(key)) {
      duplicatePoleRows++;
      continue;
    }
    poleKeys.add(key);
    poles.push(pole);
  }

  const cells: CellRow[] = [];
  for await (const row of csvRows(coverageFile, false)) {
    const cell = cellFromRow(row);
    if (cell) cells.push(cell);
  }
  if (poles.length === 0 || cells.length === 0) {
    throw new Error(`Streetlight input is empty or malformed (poles=${poles.length}, cells=${cells.length}).`);
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let start = 0; start < poles.length; start += BATCH_SIZE) {
      const batch = poles.slice(start, start + BATCH_SIZE);
      await client.query(
        `INSERT INTO streetlights
           (source, source_id, class, verified, source_updated_at, geom,
            zone, pole_id, lamp_type, wattage_w, n_lights, road_cat, coloc_count, source_provenance)
         SELECT 'BBMP', u.pole_id, u.lamp_type, TRUE, now(),
                ST_SetSRID(ST_MakePoint(u.lon, u.lat), 4326),
                u.zone, u.pole_id, u.lamp_type, u.wattage_w, u.n_lights,
                u.road_cat, u.coloc_count, 'official'
         FROM UNNEST($1::text[], $2::text[], $3::float8[], $4::float8[], $5::text[],
                     $6::float8[], $7::int[], $8::text[], $9::int[])
           AS u(pole_id, zone, lat, lon, lamp_type, wattage_w, n_lights, road_cat, coloc_count)
         ON CONFLICT (zone, pole_id) WHERE zone IS NOT NULL AND pole_id IS NOT NULL
         DO UPDATE SET source = EXCLUDED.source, source_id = EXCLUDED.source_id,
           class = EXCLUDED.class, verified = TRUE, source_updated_at = now(),
           geom = EXCLUDED.geom, lamp_type = EXCLUDED.lamp_type, wattage_w = EXCLUDED.wattage_w,
           n_lights = EXCLUDED.n_lights, road_cat = EXCLUDED.road_cat,
           coloc_count = EXCLUDED.coloc_count, source_provenance = EXCLUDED.source_provenance`,
        [
          batch.map((x) => x.poleId), batch.map((x) => x.zone), batch.map((x) => x.lat),
          batch.map((x) => x.lon), batch.map((x) => x.lampType), batch.map((x) => x.wattageW),
          batch.map((x) => x.nLights), batch.map((x) => x.roadCat), batch.map((x) => x.colocCount),
        ],
      );
    }

    for (let start = 0; start < cells.length; start += BATCH_SIZE) {
      const batch = cells.slice(start, start + BATCH_SIZE);
      await client.query(
        `INSERT INTO streetlight_coverage
           (cell_lat_min, cell_lon_min, cell_size_deg, pole_count, source, verified, source_updated_at, geom)
         SELECT u.lat_min, u.lon_min, u.cell_size, u.pole_count, 'BBMP', TRUE, now(),
                ST_MakeEnvelope(u.lon_min, u.lat_min, u.lon_min + u.cell_size,
                                u.lat_min + u.cell_size, 4326)
         FROM UNNEST($1::float8[], $2::float8[], $3::float8[], $4::int[])
           AS u(lat_min, lon_min, cell_size, pole_count)
         ON CONFLICT (cell_lat_min, cell_lon_min, cell_size_deg)
         DO UPDATE SET pole_count = EXCLUDED.pole_count, source = 'BBMP', verified = TRUE,
           source_updated_at = now(), geom = EXCLUDED.geom`,
        [batch.map((x) => x.latMin), batch.map((x) => x.lonMin), batch.map((x) => x.size), batch.map((x) => x.poleCount)],
      );
    }

    await client.query(
      `INSERT INTO data_sources (key, name, trust_rank, update_freq, last_synced_at, last_row_count, last_status, meta)
       VALUES ('bbmp_streetlights', 'BBMP Bengaluru streetlight inventory', 3, 'as_provided', now(), $1, 'ok', $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, trust_rank = EXCLUDED.trust_rank,
         update_freq = EXCLUDED.update_freq, last_synced_at = now(), last_row_count = EXCLUDED.last_row_count,
         last_status = 'ok', meta = EXCLUDED.meta`,
      [poles.length, JSON.stringify({
        source: 'BBMP', provenance: 'official', verified: true,
        poles: poles.length, coverageCells: cells.length, duplicatePoleRows,
        cellSizeDeg: 0.0025, lightsFile: path.basename(lightsFile), coverageFile: path.basename(coverageFile),
      })],
    );
    await client.query('COMMIT');
    return { poles: poles.length, coverageCells: cells.length, duplicatePoleRows };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function* csvRows(file: string, gzip: boolean): AsyncGenerator<Record<string, string>> {
  const stream = createReadStream(file);
  const input = gzip ? stream.pipe(createGunzip()) : stream;
  const lines = createInterface({ input, crlfDelay: Infinity });
  let headers: string[] | null = null;
  for await (const rawLine of lines) {
    const line = rawLine.replace(/^\uFEFF/, '');
    if (!line.trim()) continue;
    const cells = parseCsvLine(line);
    if (!headers) {
      headers = cells.map((x) => x.trim());
      continue;
    }
    yield Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
  }
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      values.push(value); value = '';
    } else value += char;
  }
  values.push(value);
  return values;
}

function poleFromRow(row: Record<string, string>): PoleRow | null {
  const poleId = row.pole_id?.trim();
  const zone = row.zone?.trim();
  const lat = numberOrNull(row.lat);
  const lon = numberOrNull(row.lon);
  if (!poleId || !zone || lat == null || lon == null || lat < 12.7 || lat > 13.25 || lon < 77.3 || lon > 77.9) return null;
  return {
    poleId, zone, lat, lon, lampType: row.lamp_type?.trim() || null,
    wattageW: numberOrNull(row.wattage_w), nLights: integerOrNull(row.n_lights),
    roadCat: row.road_cat?.trim() || null, colocCount: integerOrNull(row.coloc_count),
  };
}

function cellFromRow(row: Record<string, string>): CellRow | null {
  const latMin = numberOrNull(row.cell_lat_min);
  const lonMin = numberOrNull(row.cell_lon_min);
  const size = numberOrNull(row.cell_size_deg);
  const poleCount = integerOrNull(row.pole_count);
  if (latMin == null || lonMin == null || size == null || poleCount == null || size <= 0 || poleCount < 0) return null;
  return { latMin, lonMin, size, poleCount };
}

function numberOrNull(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function integerOrNull(value: string | undefined): number | null {
  const parsed = numberOrNull(value);
  return parsed == null ? null : Math.trunc(parsed);
}

if (process.argv[1]?.endsWith('streetlights-ingest.job.ts')) {
  ingestStreetlightDataset()
    .then((result) => { console.log('BBMP STREETLIGHT INGEST OK', result); process.exit(0); })
    .catch((error) => { console.error('BBMP STREETLIGHT INGEST FAILED', error); process.exit(1); });
}
