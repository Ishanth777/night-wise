/**
 * Imports a licensed streetlight GeoJSON FeatureCollection or KML point layer.
 *
 * This job deliberately does not download or infer lamp locations. The input
 * must be a dataset the operator is entitled to use (for example a civic GIS
 * export). Unsupported/malformed features are skipped and reported.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import '../config/env.js';
import { getPool } from '../db/pool.js';

interface Feature {
  id?: string | number;
  properties?: Record<string, unknown>;
  geometry?: { type?: string; coordinates?: unknown };
}

interface FeatureCollection {
  type?: string;
  features?: Feature[];
}

const file = process.env.STREETLIGHTS_GEOJSON_PATH ?? process.env.STREETLIGHTS_KML_PATH;
const source = process.env.STREETLIGHTS_SOURCE?.trim() || 'official_streetlights';
const verified = process.env.STREETLIGHTS_VERIFIED === 'true';

export async function importStreetlights(): Promise<{ imported: number; skipped: number }> {
  if (!file) {
    throw new Error('Set STREETLIGHTS_GEOJSON_PATH to a licensed GeoJSON FeatureCollection before importing.');
  }

  const raw = await readFile(path.resolve(file), 'utf8');
  const features = file.toLowerCase().endsWith('.kml')
    ? featuresFromKml(raw)
    : featuresFromGeoJson(raw);

  const pool = getPool();
  const client = await pool.connect();
  let imported = 0;
  let skipped = 0;
  try {
    await client.query('BEGIN');
    // A repeat import replaces only this declared source, preserving data from
    // other independently licensed providers.
    await client.query('DELETE FROM streetlights WHERE source = $1', [source]);

    const rows: Array<{
      sourceId: string;
      lampClass: string | null;
      updatedAt: Date | null;
      lng: number;
      lat: number;
    }> = [];
    for (const [index, feature] of features.entries()) {
      const point = pointFrom(feature);
      if (!point) {
        skipped += 1;
        continue;
      }
      const props = feature.properties ?? {};
      const sourceId = stringOrNull(feature.id ?? props.id ?? props.asset_id ?? props.light_id);
      const lampClass = stringOrNull(props.class ?? props.type ?? props.lamp_type ?? props.category);
      const updatedAt = validDate(props.updated_at ?? props.last_updated ?? props.source_updated_at);
      rows.push({ sourceId: sourceId ?? `feature_${index}`, lampClass, updatedAt, lng: point.lng, lat: point.lat });
    }
    for (let start = 0; start < rows.length; start += 1000) {
      const batch = rows.slice(start, start + 1000);
      await client.query(
        `INSERT INTO streetlights (source, source_id, class, verified, source_updated_at, geom)
         SELECT $1, u.source_id, u.class, $2, u.updated_at,
                ST_SetSRID(ST_MakePoint(u.lng, u.lat), 4326)
         FROM UNNEST($3::text[], $4::text[], $5::timestamptz[], $6::float8[], $7::float8[])
           AS u(source_id, class, updated_at, lng, lat)`,
        [source, verified, batch.map((row) => row.sourceId), batch.map((row) => row.lampClass),
          batch.map((row) => row.updatedAt), batch.map((row) => row.lng), batch.map((row) => row.lat)],
      );
      imported += batch.length;
    }

    await client.query(
      `INSERT INTO data_sources (key, name, trust_rank, update_freq, last_synced_at, last_row_count, last_status, meta)
       VALUES ('streetlights:' || $1, 'Streetlight GeoJSON import: ' || $1, $2, $3, now(), $4, 'ok', $5::jsonb)
       ON CONFLICT (key) DO UPDATE SET
         last_synced_at = now(), last_row_count = EXCLUDED.last_row_count,
         last_status = 'ok', meta = EXCLUDED.meta`,
      [source, verified ? 4 : 2, verified ? 'as provided by source' : 'unverified', imported,
        JSON.stringify({ imported, skipped, verified })],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { imported, skipped };
}

function featuresFromGeoJson(raw: string): Feature[] {
  const collection = JSON.parse(raw) as FeatureCollection;
  if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    throw new Error('Streetlight GeoJSON input must be a FeatureCollection.');
  }
  return collection.features;
}

/**
 * KML point support is intentionally narrow: BBMP's published layers use
 * Placemark/Point/coordinates records. Non-point KML features are ignored.
 */
function featuresFromKml(raw: string): Feature[] {
  const features: Feature[] = [];
  for (const match of raw.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi)) {
    const placemark = match[1];
    const coordinateMatch = placemark.match(/<Point\b[^>]*>[\s\S]*?<coordinates\b[^>]*>\s*([^<\s]+)[\s\S]*?<\/coordinates>[\s\S]*?<\/Point>/i);
    if (!coordinateMatch) continue;
    const [lng, lat] = coordinateMatch[1].split(',').slice(0, 2).map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const name = xmlText(placemark, 'name');
    const description = xmlText(placemark, 'description');
    features.push({
      id: name ?? undefined,
      properties: { name: name ?? '', description: description ?? '', class: description ?? '' },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    });
  }
  if (features.length === 0) {
    throw new Error('No Point Placemarks were found in the KML streetlight input.');
  }
  return features;
}

function xmlText(source: string, tag: string): string | null {
  const match = source.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].replace(/<[^>]+>/g, '').trim() || null : null;
}

function pointFrom(feature: Feature): { lat: number; lng: number } | null {
  const coordinates = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const [lng, lat] = coordinates;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  // Keep accidental world-wide datasets out of the Bengaluru-only service.
  if (lat < 12.7 || lat > 13.25 || lng < 77.3 || lng > 77.9) return null;
  return { lat, lng };
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

function validDate(value: unknown): Date | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

if (process.argv[1]?.endsWith('streetlights-import.job.ts')) {
  importStreetlights()
    .then((result) => { console.log('STREETLIGHT IMPORT OK', result); process.exit(0); })
    .catch((error) => { console.error('STREETLIGHT IMPORT FAILED', error); process.exit(1); });
}
