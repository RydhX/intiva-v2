import 'dotenv/config';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { validateEncryptionConfig } from './lib/crypto.js';

validateEncryptionConfig();

const port = Number(process.env.PORT ?? 4000);
const hostname = process.env.HOST ?? '0.0.0.0';

const app = createApp();

serve(
  {
    fetch: app.fetch,
    port,
    hostname,
  },
  (info) => {
    console.log(`[api] INTIVA v2 API listening on http://${info.address}:${info.port}`);
  },
);
