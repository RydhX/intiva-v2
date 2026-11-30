import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { hashPassword, verifyPassword } from './lib/password.js';

describe('@intiva/api core HTTP & security primitives', () => {
  it('returns structured JSON 404 with x-request-id for unknown routes', async () => {
    const app = createApp();
    const res = await app.request('/non-existent-route');
    expect(res.status).toBe(404);
    expect(res.headers.get('x-request-id')).toBeTruthy();

    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('hashes and verifies scrypt passwords accurately', () => {
    const hash = hashPassword('Admin123!');
    expect(verifyPassword('Admin123!', hash)).toBe(true);
    expect(verifyPassword('WrongPass!', hash)).toBe(false);
  });
});
