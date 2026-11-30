import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { validateEncryptionConfig } from './lib/crypto.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import type { AuthVariables } from './middleware/auth.js';
import { accountsRouter } from './routes/accounts.js';
import { applicationsRouter, onboardingSettingsRouter } from './routes/applications.js';
import { assetsRouter } from './routes/assets.js';
import { auditLogsRouter } from './routes/auditLogs.js';
import { authRouter } from './routes/auth.js';
import { contractsRouter } from './routes/contracts.js';
import { dashboardRouter } from './routes/dashboard.js';
import { healthRouter } from './routes/health.js';
import { invoicesRouter } from './routes/invoices.js';
import { notificationsRouter } from './routes/notifications.js';
import { spatialRouter } from './routes/spatial.js';
import { tenantsRouter } from './routes/tenants.js';

export type AppVariables = AuthVariables;

export function createApp() {
  // Fail-fast validation of AES-256-GCM TENANT_DATA_ENCRYPTION_KEY at startup
  validateEncryptionConfig();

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

  // Phase 2 Commercial Engine & Live Executive Dashboard Routes
  app.route('/api/tenants', tenantsRouter);
  app.route('/api/contracts', contractsRouter);
  app.route('/api/invoices', invoicesRouter);
  app.route('/api/dashboard', dashboardRouter);

  // Phase 3 Tenant Onboarding, Documents, Accounts, Audit Logs & Notifications
  app.route('/api/applications', applicationsRouter);
  app.route('/api/onboarding', onboardingSettingsRouter);
  app.route('/api/accounts', accountsRouter);
  app.route('/api/audit-logs', auditLogsRouter);
  app.route('/api/notifications', notificationsRouter);

  app.notFound(notFoundHandler);
  app.onError(errorHandler);

  return app;
}
