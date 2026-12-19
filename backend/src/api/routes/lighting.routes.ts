import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncWrap, validate } from '../middleware/validate.js';
import { NearbySchema } from '../schemas/index.js';
import { getPool } from '../../db/pool.js';

export const lightingRoutes = Router();
lightingRoutes.use(requireAuth);
lightingRoutes.get('/nearby', validate([{schema:NearbySchema,source:'query'}]), asyncWrap(async (req,res) => {
  const {lat,lng,radiusM} = req.query as unknown as {lat:number;lng:number;radiusM:number};
  const r=await getPool().query(`WITH p AS (SELECT ST_SetSRID(ST_MakePoint($2,$1),4326)::geography g),
    points AS (
      SELECT l.id::text id, ST_Y(l.geom) lat, ST_X(l.geom) lng, l.source,
        l.source_updated_at observed_at, 'inventory' kind, 'unknown' condition
      FROM streetlights l,p WHERE ST_DWithin(l.geom::geography,p.g,$3)
      UNION ALL
      SELECT 'audit_'||a.id, ST_Y(a.geom), ST_X(a.geom), 'field audit', a.observed_at,
        'audit', a.condition FROM lighting_audits a,p
      WHERE a.observed_at > now()-interval '180 days' AND ST_DWithin(a.geom::geography,p.g,$3)
    ) SELECT * FROM points ORDER BY ST_Distance(ST_SetSRID(ST_MakePoint(lng,lat),4326)::geography,(SELECT g FROM p)) LIMIT 300`,[lat,lng,radiusM]);
  res.set('Cache-Control','no-store').json({data:r.rows});
}));
