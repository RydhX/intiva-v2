import type { HealthResponse } from '@intiva/shared';
import { Hono } from 'hono';
import { checkDatabaseHealth } from '../db/index.js';

export const healthRouter = new Hono();

healthRouter.get('/health', async (c) => {
  const dbHealth = await checkDatabaseHealth();
  const payload: HealthResponse = {
    status: dbHealth.connected ? 'ok' : 'degraded',
    service: '@intiva/api',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database: dbHealth,
  };

  return c.json(payload, dbHealth.connected ? 200 : 503);
});
