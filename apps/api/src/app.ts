import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import type { AuthVariables } from './middleware/auth.js';
import { assetsRouter } from './routes/assets.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { spatialRouter } from './routes/spatial.js';

export type AppVariables = AuthVariables;

export function createApp() {
  const app = new Hono<{ Variables: AppVariables }>();

  app.use('*', async (c, next) => {
    const requestId = c.req.header('x-request-id') ?? randomUUID();
    c.set('requestId', requestId);
    c.header('x-request-id', requestId);
    await next();
  });

  app.use('*', logger());

  const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return allowedOrigins[0] ?? 'http://localhost:5173';
        if (allowedOrigins.includes(origin)) return origin;
        return allowedOrigins[0] ?? 'http://localhost:5173';
      },
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    }),
  );

  // System health (both /health and /api/health)
  app.route('/', healthRouter);
  app.route('/api', healthRouter);

  // Phase 1 API Routes
  app.route('/api/auth', authRouter);
  app.route('/api', spatialRouter);
  app.route('/api/assets', assetsRouter);

  app.notFound(notFoundHandler);
  app.onError(errorHandler);

  return app;
}
