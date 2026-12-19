import { getPool } from '../db/pool.js';
import log from '../lib/logger.js';

export function checkinAlertsConfigured() {
  return !!process.env.NIGHTWISE_CHECKIN_WEBHOOK?.startsWith('https://') &&
    !!process.env.NIGHTWISE_CHECKIN_WEBHOOK_SECRET;
}

/** Optional operator webhook. No location is included in a notification. */
export async function deliverOverdueCheckins() {
  // Erase location and contact details once a share expires.
  await getPool().query('UPDATE journey_shares SET lat=NULL,lng=NULL,contact_email=NULL,stopped_at=COALESCE(stopped_at,now()) WHERE expires_at <= now() AND (lat IS NOT NULL OR contact_email IS NOT NULL)');
  const url = process.env.NIGHTWISE_CHECKIN_WEBHOOK;
  const secret = process.env.NIGHTWISE_CHECKIN_WEBHOOK_SECRET;
  if (!checkinAlertsConfigured() || !url || !secret) return;
  const db = await getPool().connect();
  try {
    await db.query('BEGIN');
    const due = await db.query(`SELECT id,contact_email,next_checkin_at FROM journey_shares
      WHERE contact_email IS NOT NULL AND stopped_at IS NULL AND expires_at > now()
        AND next_checkin_at < now() AND notified_for IS DISTINCT FROM next_checkin_at
      ORDER BY next_checkin_at FOR UPDATE SKIP LOCKED LIMIT 20`);
    for (const row of due.rows) {
      const key = row.id + ':' + new Date(row.next_checkin_at).toISOString();
      try {
        const response = await fetch(url, {method:'POST', signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+secret,'Idempotency-Key':key},
          body:JSON.stringify({event:'checkin_overdue', contactEmail:row.contact_email, dueAt:row.next_checkin_at})});
        if (response.ok) await db.query('UPDATE journey_shares SET notified_for=next_checkin_at WHERE id=$1',[row.id]);
        else log.warn({status:response.status},'check-in webhook rejected');
      } catch { log.warn('check-in webhook unavailable'); }
    }
    await db.query('COMMIT');
  } catch (err) { await db.query('ROLLBACK'); throw err; } finally { db.release(); }
}
