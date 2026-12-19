import { getPool } from '../db/pool.js';

/** Sample mapped pedestrian tags. Unknown tags remain unknown. */
export async function accessibilityEvidence(coords: number[][]) {
  const r = await getPool().query(`WITH line AS (
      SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) g
    ), points AS (
      SELECT ST_LineInterpolatePoint(g, i::float8 / n) p
      FROM line CROSS JOIN LATERAL (SELECT greatest(1,least(300,ceil(ST_Length(g::geography)/50)::int)) n) steps
      CROSS JOIN LATERAL generate_series(0,n) i
    ), matched AS (
      SELECT road.props FROM points p LEFT JOIN LATERAL (
        SELECT r.props FROM roads r WHERE r.geom && ST_Expand(p.p,0.0003)
          AND ST_DWithin(r.geom::geography,p.p::geography,25)
        ORDER BY r.geom::geography <-> p.p::geography LIMIT 1
      ) road ON true
    ) SELECT count(*)::int total,
      count(*) FILTER(WHERE props->>'highway'='steps')::int steps,
      count(*) FILTER(WHERE props->>'sidewalk' IN ('yes','both','left','right'))::int sidewalk,
      count(*) FILTER(WHERE props->>'wheelchair'='yes')::int "wheelchairYes",
      count(*) FILTER(WHERE props->>'wheelchair'='no')::int "wheelchairNo",
      count(*) FILTER(WHERE props->>'wheelchair' IS NULL OR props IS NULL)::int "wheelchairUnknown"
      FROM matched`, [JSON.stringify({type:'LineString',coordinates:coords})]);
  return { ...r.rows[0], note:'Approximate samples of mapped tags. Access and conditions may differ. Step avoidance is a routing preference.' };
}
