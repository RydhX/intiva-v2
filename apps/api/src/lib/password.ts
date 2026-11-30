import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/**
 * Hashes a password with Node's built-in scrypt (zero native build dependencies).
 * Accepts an optional deterministic salt hex for reproducible seed data.
 */
export function hashPassword(password: string, deterministicSaltHex?: string): string {
  const salt = deterministicSaltHex ?? randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS).toString('hex');
  return `scrypt$N=${SCRYPT_PARAMS.N},r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const [, , salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}
