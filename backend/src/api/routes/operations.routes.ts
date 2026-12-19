import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncWrap, validate } from '../middleware/validate.js';
import { getPool } from '../../db/pool.js';
import { LatSchema, LngSchema } from '../schemas/index.js';

export const operationsRoutes = Router();
operationsRoutes.use(requireAuth, requireRole('admin','moderator'));
const audit = z.object({ lat: LatSchema, lng: LngSchema, condition: z.enum(['working','out']),
  observedAt: z.string().datetime({offset:true}).refine(s => Date.parse(s) <= Date.now() && Date.parse(s) > Date.now()-180*864e5, 'Observation must be within 180 days'),
  evidence: z.string().trim().min(10).max(500) });
operationsRoutes.post('/lighting-audits', requireRole('admin'),
  validate([{schema:audit,source:'body'}]), asyncWrap(async (req,res) => {
    const a = req.body;
    const user = (req as unknown as {user:{sub:string}}).user.sub;
    const result = await getPool().query('INSERT INTO lighting_audits(reviewer_id,geom,condition,observed_at,evidence) VALUES($1,ST_SetSRID(ST_MakePoint($2,$3),4326),$4,$5,$6) RETURNING id',
      [user,a.lng,a.lat,a.condition,a.observedAt,a.evidence]);
    res.status(201).json({data:result.rows[0]});
  }));
operationsRoutes.get('/quality', asyncWrap(async (_req,res) => {
  const db = getPool();
  const [shops, lights, reports, dupes, feedback, cells] = await Promise.all([
    db.query(`SELECT count(*)::int total, count(*) FILTER(WHERE hours_known)::int hours_known,
      count(*) FILTER(WHERE source_updated_at < now()-interval '90 days')::int stale FROM shops`),
    db.query(`SELECT count(*)::int inventory, (SELECT count(*)::int FROM streetlight_coverage) coverage_cells,
      (SELECT count(*)::int FROM lighting_audits WHERE observed_at > now()-interval '180 days') recent_audits FROM streetlights`),
    db.query(`SELECT count(*) FILTER(WHERE conflict_flag)::int conflicting,
      count(*) FILTER(WHERE status='pending') pending FROM safety_reports`),
    db.query(`SELECT count(*)::int pairs FROM shops a JOIN shops b ON a.id<b.id
      AND lower(trim(a.name))=lower(trim(b.name)) AND a.name IS NOT NULL
      AND b.geom && ST_Expand(a.geom,0.00015)
      AND ST_DWithin(a.geom::geography,b.geom::geography,15)`),
    db.query(`SELECT category, value, count(*)::int n FROM journey_feedback
      WHERE moderation_status='reviewed' GROUP BY category,value ORDER BY category,value`),
    db.query(`SELECT round(ST_Y(geom)::numeric,2)::float8 lat, round(ST_X(geom)::numeric,2)::float8 lng,
      count(*)::int reports FROM safety_reports WHERE status='published'
      AND created_at > now()-interval '30 days'
      GROUP BY 1,2 HAVING count(*) >= 3 ORDER BY reports DESC LIMIT 200`),
  ]);
  res.set('Cache-Control','no-store').json({data:{shops:shops.rows[0], lights:lights.rows[0],
    reports:reports.rows[0], duplicateCandidates:dupes.rows[0].pairs,
    reviewedFeedback:feedback.rows, reportAreas:cells.rows,
    note:'Areas are rounded to 0.01 degrees and suppressed below three reports. Duplicate candidates require review.'}});
}));
operationsRoutes.get('/feedback/pending', requireRole('admin'), asyncWrap(async (_req,res) => {
  const r = await getPool().query(`SELECT id,category,value,comment,submitted_at FROM journey_feedback
    WHERE moderation_status='pending' ORDER BY submitted_at LIMIT 100`);
  res.set('Cache-Control','no-store').json({data:r.rows});
}));
operationsRoutes.post('/feedback/:id/review', requireRole('admin'),
  validate([{schema:z.object({status:z.enum(['reviewed','rejected']), verification:z.enum(['verified','unverified','conflicting'])}),source:'body'}]),
  asyncWrap(async (req,res) => {
    if (!/^\d+$/.test(req.params.id)) { res.status(400).end(); return; }
    const r=await getPool().query('UPDATE journey_feedback SET moderation_status=$2,verification_status=$3 WHERE id=$1',
      [req.params.id,req.body.status,req.body.verification]);
    res.status(r.rowCount ? 204 : 404).end();
  }));
