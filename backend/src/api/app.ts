/** Express app factory (plan §13): transport layer only — zero business logic. */
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { getEnv } from '../config/env.js';
import log from '../lib/logger.js';
import { authRoutes } from './routes/auth.routes.js';
import { routeRoutes } from './routes/routes.routes.js';
import { reportRoutes } from './routes/reports.routes.js';
import { emergencyRoutes } from './routes/emergency.routes.js';
import { placeRoutes } from './routes/places.routes.js';
import { meRoutes } from './routes/me.routes.js';
import { shareRoutes } from './routes/shares.routes.js';
import { operationsRoutes } from './routes/operations.routes.js';
import { lightingRoutes } from './routes/lighting.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { rateLimitGlobal } from './middleware/ratelimit.js';
import { checkinAlertsConfigured } from '../services/checkin-notifications.js';
import { API_REVISION, API_CAPABILITIES } from '../config/api-version.js';
import { fileURLToPath } from 'node:url';

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({
    origin: env.NODE_ENV === 'production'
      ? (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean)
      : true,
    credentials: true,
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger: log, redact: ['req.headers.authorization'] }));
  app.use(rateLimitGlobal);

  app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({
      ok: true, version: '1.0', apiRevision: API_REVISION,
      capabilities: [...API_CAPABILITIES, 'evidence-bands', 'journey-sharing', 'accessibility-evidence', 'operations', ...(checkinAlertsConfigured() ? ['checkin-alerts'] : [])], time: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/routes', routeRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/emergency', emergencyRoutes);
  app.use('/api/places', placeRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/shares', shareRoutes);
  app.use('/api/operations', operationsRoutes);
  app.use('/api/lighting', lightingRoutes);
  app.use('/operations', express.static(fileURLToPath(new URL('../../public/operations/', import.meta.url))));
  app.use('/share', express.static(fileURLToPath(new URL('../../public/share/', import.meta.url))));
  app.use('/moderation', express.static(fileURLToPath(new URL('../../public/moderation/', import.meta.url)), {
    index: 'index.html', setHeaders: res => res.setHeader('Cache-Control', 'no-store'),
  }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
