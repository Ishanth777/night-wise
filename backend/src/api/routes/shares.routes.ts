import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getPool } from '../../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncWrap, validate } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { checkinAlertsConfigured } from '../../services/checkin-notifications.js';
import { LatSchema, LngSchema } from '../schemas/index.js';

export const shareRoutes = Router();
const point = z.object({ lat: LatSchema, lng: LngSchema });
const create = z.object({ minutes: z.number().int().min(15).max(240),
  checkinMinutes: z.number().int().min(5).max(60), point, contactEmail: z.string().email().max(254).optional() });
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
function owner(req: import('express').Request) {
  return (req as unknown as { user: { sub: string } }).user.sub;
}
// The viewer submits the token in the body, so it never appears in server access URLs.
shareRoutes.post('/view', validate([{ schema: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }), source: 'body' }]),
  asyncWrap(async (req, res) => {
    const row = await getPool().query(`SELECT lat, lng, updated_at, expires_at,
      next_checkin_at < now() AS checkin_overdue FROM journey_shares
      WHERE token_hash=$1 AND stopped_at IS NULL AND expires_at > now()`, [hash(req.body.token)]);
    if (!row.rowCount) throw new HttpError(404, 'NOT_FOUND', 'Sharing has ended or the link is invalid');
    res.set('Cache-Control', 'no-store').json({ data: row.rows[0] });
  }));
shareRoutes.use(requireAuth);
shareRoutes.post('/', validate([{ schema: create, source: 'body' }]), asyncWrap(async (req, res) => {
  const token = randomBytes(32).toString('hex');
  const { minutes, checkinMinutes, point: p, contactEmail } = req.body;
  if (contactEmail && !checkinAlertsConfigured())
    throw new HttpError(503,'NOT_CONFIGURED','Trusted contact alerts are not configured');
  const db = await getPool().connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner(req)]);
    await db.query('UPDATE journey_shares SET stopped_at=now(), lat=NULL, lng=NULL, contact_email=NULL WHERE user_id=$1 AND stopped_at IS NULL', [owner(req)]);
    const r = await db.query(`INSERT INTO journey_shares(user_id,token_hash,lat,lng,updated_at,expires_at,checkin_minutes,next_checkin_at,contact_email)
      VALUES($1,$2,$3,$4,now(),now()+make_interval(mins => $5::int),$6::int,now()+make_interval(mins => $6::int),$7)
      RETURNING id, expires_at, next_checkin_at`, [owner(req), hash(token), p.lat, p.lng, minutes, checkinMinutes, contactEmail ?? null]);
    await db.query('COMMIT');
    res.status(201).set('Cache-Control','no-store').json({ data: { ...r.rows[0], token } });
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}));
shareRoutes.patch('/:id', validate([{ schema: z.object({ point: point.optional(), checkin: z.boolean().optional() }), source: 'body' }]),
  asyncWrap(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw new HttpError(400,'VALIDATION_ERROR','Invalid share');
    const p = req.body.point;
    const r = await getPool().query(`UPDATE journey_shares SET
      lat=COALESCE($3,lat), lng=COALESCE($4,lng),
      updated_at=CASE WHEN $3::float8 IS NOT NULL THEN now() ELSE updated_at END,
      next_checkin_at=CASE WHEN $5 THEN now()+checkin_minutes*interval '1 minute' ELSE next_checkin_at END
      WHERE id=$1 AND user_id=$2 AND stopped_at IS NULL AND expires_at>now()
      RETURNING expires_at, next_checkin_at`, [req.params.id, owner(req), p?.lat ?? null, p?.lng ?? null, req.body.checkin === true]);
    if (!r.rowCount) throw new HttpError(404,'NOT_FOUND','Sharing has ended');
    res.set('Cache-Control','no-store').json({ data: r.rows[0] });
  }));
shareRoutes.delete('/:id', asyncWrap(async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) throw new HttpError(400,'VALIDATION_ERROR','Invalid share');
  await getPool().query('UPDATE journey_shares SET stopped_at=now(),lat=NULL,lng=NULL,contact_email=NULL WHERE id=$1 AND user_id=$2', [req.params.id, owner(req)]);
  res.status(204).end();
}));
